# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy"]
# ///
"""Show the light cleanup beside the raw trainers and the full cleanup, and count what it did.

  uv run light.py --run DIR --light NAME --full NAME --marks CSV [--marks CSV] [--eyes CSV] --out DIR [--zoom 5] [--only a,b]
      writes DIR/raw-light-full.png with a row per picture, and DIR/results.csv. Prints how many pictures
      sit on a clean grid, how tall they are in drawn blocks, how many fit the canvas and pass each rule
  uv run light.py --self-test

--run holds raw/ and the two folders clean.py wrote, NAME with --light and with --full. The rules are
those of score.py, plus the height limits. --marks has the heads high read by eye on the raw figures
(columns photo, model, type, try, raw_heads) and --eyes says by eye whether both eyes are still there
(columns picture, eyes). A picture without a mark has that rule left out.

A grid is found when 90% of the figure's raw pixels look like the cells drawn back over them, and the blocks are
as large as the raw picture's own color changes say. Neither uses the code that placed the grid.
"""
import argparse, csv, json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from clean import CANVASES, crop, right_height
from folders import outside_repo, refuses_repo
from pictures import named
from score import RULES, marked, score
from sheets import GAP, GREY, HEAD

ALIKE = 40  # most a raw pixel may differ from its cell on a channel; also the least that is a hard change
BACKGROUND = 90  # most a background pixel differs from the picture's border on a channel
REDRAWN = 0.9  # share of the figure that must look like its cells
SIZE_OFF = 0.1  # how far the two block sizes may be apart
LABEL_WIDE = 430


def redrawn(raw, cells, rows, columns, box):
    """Share of the figure's raw pixels in this box that look like the cell drawn over them. One under no cell doesn't."""
    border = np.concatenate([raw[:8].reshape(-1, 3), raw[-8:].reshape(-1, 3), raw[:, :8].reshape(-1, 3), raw[:, -8:].reshape(-1, 3)])
    figure = np.abs(raw.astype(int) - np.median(border, axis=0)).max(axis=2) > BACKGROUND
    big, drawn = np.zeros(raw.shape, int), np.zeros(figure.shape, bool)
    part = np.s_[rows[0]:rows[-1], columns[0]:columns[-1]]
    cells = cells.repeat(np.diff(rows), axis=0).repeat(np.diff(columns), axis=1)
    big[part], drawn[part] = cells[..., :3], cells[..., 3] > 0
    alike = drawn & (np.abs(raw - big).max(axis=2) <= ALIKE)
    left, top, right, bottom = box
    inside = np.s_[top:bottom, left:right]
    return float(alike[inside][figure[inside]].mean())


def change_distance(figure):
    """The most common distance, in raw pixels, between two hard color changes along a line."""
    counts = np.zeros(max(figure.shape[:2]) + 2)
    for lines in (figure.astype(int), figure.astype(int).transpose(1, 0, 2)):
        change = np.pad(np.abs(lines[:, 2:] - lines[:, :-2]).max(axis=2), ((0, 0), (1, 1)))
        for line in change:
            # A blended edge changes over a few pixels, and its steepest place counts once.
            peaks = np.flatnonzero((line[1:-1] > ALIKE) & (line[1:-1] > line[:-2]) & (line[1:-1] >= line[2:]))
            np.add.at(counts, np.diff(peaks), 1)
    # Blocks of one picture differ by a pixel or so.
    near = np.convolve(counts, np.ones(3), "same")
    at = int(near.argmax())
    around = np.arange(max(at - 2, 0), min(at + 3, len(counts)))
    return float((around * counts[around]).sum() / max(counts[around].sum(), 1))


def measure(raw, sprite, checks, raw_heads=None, eyes=""):
    """The two grid counts and the rules for one light sprite."""
    cells = crop(sprite)
    tall, wide = cells.shape[:2]
    rows, columns = np.array(checks["rows"]), np.array(checks["columns"])
    left, top, right, bottom = checks["raw_box"]
    share, block = redrawn(raw, cells, rows, columns, checks["raw_box"]), (bottom - top) / tall
    changes = change_distance(raw[top:bottom, left:right])
    ratio_error = round(wide / tall / ((right - left) / (bottom - top)) - 1, 4)
    found = score(sprite, "trainer", {"rows_kept": list(range(tall)), "drawn": [wide, tall], "ratio_error": ratio_error},
                  raw_heads or 4, eyes)
    rules = {"height": right_height(cells, CANVASES["trainer"])} | {rule: found[f"right_{rule}"] for rule in RULES["trainer"]}
    if not raw_heads:  # both start from the chin
        rules["skin"] = rules["heads"] = ""
    return {"columns": wide, "rows": tall, "fits": checks["fits"], "color_count": checks["colors"],
            "redrawn": round(share, 3), "block": round(block, 2), "change_distance": round(changes, 2),
            "grid": share >= REDRAWN and abs(changes / block - 1) <= SIZE_OFF,
            "ratio_error": ratio_error, "black_share": found["black_share"], **rules}


def label(row):
    rules = ("height", *RULES["trainer"])
    size = f"{row['columns']}x{row['rows']} px, {row['color_count']} colors" + ("" if row["fits"] else ", TOO LARGE for 80x80")
    said = [("grid found" if row["grid"] else "NO CLEAN GRID") + f" ({row['redrawn']:.1%} redrawn, block {row['block']:.1f}, changes {row['change_distance']:.1f})"]
    for name, wanted in (("passes", True), ("misses", False), ("not marked", "")):
        if which := [rule for rule in rules if row[rule] is wanted or row[rule] == wanted == ""]:
            said.append(f"{name}: {', '.join(which)}")
    return [size, *said]


def sheet(pictures, zoom):
    """A row per picture: raw, light and full, every drawn pixel at the same size. pictures has a name, three images and the light one's lines."""
    big, font, small = (ImageFont.load_default(size) for size in (28, 18, 14))
    drawn = []
    for name, raw, light, full, lines in pictures:
        scale = light.height * zoom / raw.height
        tiles = [raw.resize((round(raw.width * scale), light.height * zoom), Image.Resampling.LANCZOS),
                 *(tile.resize((tile.width * zoom, tile.height * zoom), Image.Resampling.NEAREST) for tile in (light, full))]
        drawn.append((name, tiles, lines))
    wide = [max(LABEL_WIDE, *(tiles[c].width for _, tiles, _ in drawn)) for c in range(3)]
    foot = 5 * 20 + 2 * GAP
    im = Image.new("RGB", (GAP + sum(wide) + 3 * GAP, 2 * HEAD + sum(HEAD + max(tile.height for tile in tiles) + foot for _, tiles, _ in drawn)), GREY)
    pen = ImageDraw.Draw(im)
    starts = [GAP + sum(wide[:c]) + c * GAP for c in range(3)]
    for x, title in zip(starts, ("raw", "light", "full")):
        pen.text((x, GAP), title, fill="yellow", font=big)
    y = 2 * HEAD
    for name, tiles, lines in drawn:
        pen.line((0, y - GAP // 2, im.width, y - GAP // 2), fill=(90, 90, 90), width=2)
        pen.text((GAP, y), name, fill="yellow", font=font)
        y += HEAD + max(tile.height for tile in tiles)
        for x, width, tile in zip(starts, wide, tiles):
            im.paste(tile, (x + (width - tile.width) // 2, y - tile.height), tile)
        for i, line in enumerate(lines):
            pen.text((starts[1], y + 6 + 20 * i), line, fill="white", font=small)
        y += foot
    return im


def self_test():
    refuses_repo(p, "--out")
    rng = np.random.default_rng(5)
    cells = np.full((40, 24, 4), 255, np.uint8)
    cells[..., :3] = rng.choice([(20, 20, 30), (220, 60, 50), (70, 110, 200), (240, 190, 140)], (40, 24))

    def counted(raw, cells, rows, columns):
        sprite = np.zeros((80, 80, 4), np.uint8)
        sprite[78 - len(cells):78, 10:10 + cells.shape[1]] = cells
        # On a background, as the raw pictures are.
        box = [20, 20, 20 + raw.shape[1], 20 + raw.shape[0]]
        raw = np.stack([np.pad(raw[..., i], 20, constant_values=v) for i, v in enumerate((255, 0, 255))], axis=2)
        checks = {"rows": [y + 20 for y in rows], "columns": [x + 20 for x in columns], "raw_box": box, "fits": True, "colors": 4}
        return measure(raw, sprite, checks, 4.0, True)

    raw = cells[..., :3].repeat(12, 0).repeat(12, 1)
    rows, columns = list(range(0, 481, 12)), list(range(0, 289, 12))
    good = counted(raw, cells, rows, columns)
    assert good["grid"] and good["redrawn"] == 1 and abs(good["change_distance"] - 12) < 0.5, good
    assert (good["columns"], good["rows"]) == (24, 40) and good["height"] is False and good["colors"] is True, good
    # A grid twice as fine draws the picture back perfectly, so the block size has to catch it.
    half = cells[:20, :12].repeat(2, 0).repeat(2, 1)
    fine = counted(raw[:240, :144], half, list(range(0, 241, 6)), list(range(0, 145, 6)))
    assert fine["redrawn"] == 1 and not fine["grid"], fine
    coarse = counted(raw, cells[::2, ::2], rows[::2], columns[::2])
    assert coarse["redrawn"] < REDRAWN and not coarse["grid"], coarse
    # Lines half a block off have the right size, so the redraw has to catch them.
    off = counted(raw, cells[:-1, :-1], [y + 6 for y in rows[:-1]], [x + 6 for x in columns[:-1]])
    assert abs(off["change_distance"] / off["block"] - 1) <= SIZE_OFF and not off["grid"], off
    # A part of the figure that got no cells counts against the grid.
    lost = cells.copy()
    lost[10:20, 4:20, 3] = 0
    assert counted(raw, lost, rows, columns)["redrawn"] < REDRAWN
    # Half the figure drawn in blocks a third as large.
    mixed = raw.copy()
    mixed[:240] = rng.choice([(20, 20, 30), (240, 190, 140)], (60, 72)).repeat(4, 0).repeat(4, 1)
    assert not counted(mixed, cells, rows, columns)["grid"]
    # No mark, no verdict on what starts from the chin.
    assert "not marked: skin, heads, eyes" in label(good | {"skin": "", "heads": "", "eyes": ""})
    # Three columns in order, the light sprite and the raw figure equally tall.
    red, green, blue = ((255, 0, 0), (0, 255, 0), (0, 0, 255))
    page = np.asarray(sheet([("a", *(Image.new("RGBA", size, color) for size, color in (((100, 200), red), ((10, 20), green), ((9, 18), blue))), [])], 5))
    places = [np.argwhere((page == color).all(axis=2)) for color in (red, green, blue)]
    assert places[0][:, 1].max() < places[1][:, 1].min() and places[1][:, 1].max() < places[2][:, 1].min()
    assert [np.ptp(place[:, 0]) + 1 for place in places] == [100, 100, 90]
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--run", type=Path)
    p.add_argument("--light")
    p.add_argument("--full")
    p.add_argument("--marks", type=Path, action="append", default=[])
    p.add_argument("--eyes", type=Path)
    p.add_argument("--out", type=outside_repo)
    p.add_argument("--only", type=lambda v: v.split(","), default=[""], help="only pictures whose name has one of these in it, comma separated")
    p.add_argument("--zoom", type=int, default=5)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
        raise SystemExit
    if not (args.run and args.light and args.full and args.out):
        p.error("give --run, --light, --full and --out")
    checks = json.loads((args.run / args.light / "checks.json").read_text())
    raw_heads = marked(args.marks, "raw_heads", lambda r: "_".join((r["photo"], r["model"].split("/")[-1], r["type"], r["try"])))
    eyes = marked([args.eyes] if args.eyes else [], "eyes", lambda r: r["picture"])
    # The newest photos have a hash for a name. They come first, then the numbered ones by model.
    stems = sorted((s for s in checks if any(part in s for part in args.only)), key=lambda s: (len(s.split("_")[0]) < 3, s.split("_")[1], s))
    rows, pictures = {}, []
    for stem in stems:
        raw = Image.open(args.run / "raw" / f"{stem}.png").convert("RGB")
        light, full = (np.asarray(Image.open(args.run / name / f"{stem}.png").convert("RGBA")) for name in (args.light, args.full))
        rows[stem] = measure(np.asarray(raw), light, checks[stem], float(raw_heads.get(stem, 0)), {"yes": True, "no": False}.get(eyes.get(stem), ""))
        photo, model, _, n = stem.split("_")
        pictures.append((named(f"photo {photo}  {model} {n}", photo), raw.convert("RGBA").crop(checks[stem]["raw_box"]),
                         *(Image.fromarray(crop(tile)) for tile in (light, full)), label(rows[stem])))
        print(stem, *label(rows[stem]), sep=" | ")
    args.out.mkdir(parents=True, exist_ok=True)
    with (args.out / "results.csv").open("w", newline="") as f:
        table = csv.DictWriter(f, ["picture", *next(iter(rows.values()))])
        table.writeheader()
        table.writerows({"picture": stem, **row} for stem, row in rows.items())
    tall = sorted(row["rows"] for row in rows.values())
    print(f"{len(rows)} pictures. Rows drawn: {tall[0]} to {tall[-1]}, middle {tall[len(tall) // 2]}")
    for rule in ("grid", "fits", "height", *RULES["trainer"]):
        print(f"{rule}: {sum(row[rule] is True for row in rows.values())} of {sum(row[rule] != '' for row in rows.values())}")
    sheet(pictures, args.zoom).save(args.out / "raw-light-full.png")
    print(args.out / "raw-light-full.png")
