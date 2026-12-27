# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy"]
# ///
"""The standard cleanup with "Size down" on each grid beside the same with nearest pixel. No model calls.

  uv run size_sheet.py --raw DIR [--raw DIR] [--beside "trainer:before=DIR"] --out DIR
      writes DIR/sheet.png and DIR/results.csv: a row per raw picture with the figure without its background,
      a column for each --beside of its type, then the drawn grid, for trainers its bent lines, and nearest pixel
  uv run size_sheet.py --self-test

The pictures in the hard/ beside a --raw folder are on the sheet too, unless a --beside folder lacks them.
--beside shows the sprites an earlier clean.py made of the same pictures, from its --out folder. Size and
colors are under each sprite, with the rows the model drew and how far the sprite is from them,
the rules it misses and the steps that did not run without the grid.
"""
import argparse, csv, json, tempfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from clean import CANVASES, STEPS, clean, crop, drifting, overworld_figure, preset, right_height, trainer_figure, usable
from folders import outside_repo, refuses_repo, with_hard
from one_cleanup import make, rules
from pictures import named
from sheets import GAP, GREY

ZOOM = {"trainer": 4, "overworld": 9}
WIDE, LINE, HEAD = 340, 17, 130  # a column, a line of text, and the counts over the columns
SIZES = {"grid": "drawn grid", "bent": "bent grid lines", "nearest": "nearest pixel"}


def kind_of(path):
    return path.stem.split("_")[-2]


def skipped(kind, size):
    """The labels of the standard steps that this way to size down leaves out."""
    asked = preset("standard", kind) | {"size": size}
    runs = usable(asked, kind)
    return [step["label"] for step in STEPS if asked[step["name"]] and not runs[step["name"]]]


def made(job):
    """The raw figure without its background, the rows the model drew, then the figure, colors, rules and skipped steps per column."""
    path, beside = job
    kind, columns = kind_of(path), {}
    with tempfile.TemporaryDirectory() as tmp:
        found = make(path, kind, preset("raw", kind) | {"background": True}, Path(tmp))
        raw = crop(np.asarray(Image.open(Path(tmp, "sprite.png")).convert("RGBA")))
        for label, folder in beside:
            sprite = np.asarray(Image.open(folder / path.name).convert("RGBA"))
            found = json.loads((folder / "checks.json").read_text())[path.stem]
            found["right_height"] = right_height(crop(sprite), CANVASES[kind])  # by today's limits, like the other columns
            columns[label] = crop(sprite), found["colors"], rules(sprite, kind, preset("full", kind), found), []
        for size, label in SIZES.items():
            if usable(preset("standard", kind) | {"size": size}, kind)["size"] != size:
                continue  # not a choice for this type
            found = make(path, kind, preset("standard", kind) | {"size": size}, Path(tmp))
            sprite = np.asarray(Image.open(Path(tmp, "sprite.png")).convert("RGBA"))
            columns[label + (", standard" if preset("standard", kind)["size"] == size else "")] = crop(sprite), found["colors"], found["rules"], skipped(kind, size)
            if size == "grid":
                drawn = found["drawn"][1]
    return raw, drawn, columns


def caption(drawn, cells, colors, met, left_out):
    missed = [rule for rule, passed in met.items() if passed is False]
    more = len(cells) - drawn
    change = f"{abs(more)} rows {'added' if more > 0 else 'dropped'}, {more / drawn:+.0%}" if more else "height kept"
    lines = [f"{cells.shape[1]} x {len(cells)}, {colors} colors", f"drawn in {drawn} rows: {change}",
             "misses: " + ", ".join(missed) if missed else "all counted rules pass"]
    return lines + [f"skipped: {label}" for label in left_out]


def part(kind, paths, results):
    """The rows of one sprite type, with how many sprites meet each rule over each column."""
    zoom, names = ZOOM[kind], list(results[0][2])
    tall = max(len(cells) for *_, columns in results for cells, *_ in columns.values()) * zoom
    row = tall + 2 * GAP + LINE * (3 + max(len(caption(drawn, *column)) for _, drawn, columns in results for column in columns.values()))
    im = Image.new("RGB", (WIDE * (1 + len(names)), HEAD + row * len(paths)), GREY)
    pen, font, small = ImageDraw.Draw(im), ImageFont.load_default(17), ImageFont.load_default(12)
    pen.text((GAP, 8), f"{len(paths)} {kind} pictures: raw figure", fill="yellow", font=font)
    for c, name in enumerate(names, 1):
        met = [columns[name][2] for *_, columns in results]
        counts = [f"{rule} {sum(one.get(rule) is True for one in met)}/{sum(one.get(rule) is not None for one in met)}"
                  for rule in met[0] if any(one.get(rule) is not None for one in met)]
        pen.text((c * WIDE + GAP, 8), name, fill="yellow", font=font)
        for i in range(0, len(counts), 2):
            pen.text((c * WIDE + GAP, 34 + LINE * (i // 2)), ",  ".join(counts[i:i + 2]), fill="white", font=small)
    for i, (path, (raw, drawn, columns)) in enumerate(zip(paths, results)):
        y = HEAD + i * row
        pen.line((0, y, im.width, y), fill=(90, 90, 90), width=2)
        pen.text((GAP, y + 4), named(path.stem.replace("_", " "), path.stem), fill="yellow", font=small)
        base = y + GAP + LINE + tall
        # The raw figure is as tall on the sheet as the standard sprite.
        high = len(next(cells for name, (cells, *_) in columns.items() if name.endswith("standard"))) * zoom
        shown = Image.fromarray(raw).resize((max(1, round(raw.shape[1] * high / len(raw))), high), Image.Resampling.LANCZOS)
        im.paste(shown, ((WIDE - shown.width) // 2, base - high), shown)
        pen.text((GAP, base + 4), f"{raw.shape[1]} x {len(raw)} raw pixels", fill="white", font=small)
        for c, column in enumerate(columns.values(), 1):
            tile = Image.fromarray(column[0])
            tile = tile.resize((tile.width * zoom, tile.height * zoom), Image.Resampling.NEAREST)
            im.paste(tile, (c * WIDE + (WIDE - tile.width) // 2, base - tile.height), tile)
            for n, line in enumerate(caption(drawn, *column)):
                pen.text((c * WIDE + GAP, base + 4 + LINE * n), line, fill="white", font=small)
    return im


def in_all(paths, beside):
    """The pictures that every --beside folder of their type has a sprite of, after naming the others. An older run may not have those in hard/."""
    kept = []
    for path in paths:
        if without := [str(folder) for kind, _, folder in beside if kind == kind_of(path) and not (folder / path.name).exists()]:
            print(f"left out, {path.name} is not in {', '.join(without)}")
        else:
            kept.append(path)
    return kept


def sheet(paths, beside, out):
    out.mkdir(parents=True, exist_ok=True)
    paths = sorted(paths, key=lambda path: (kind_of(path) == "overworld", path.stem))
    with ProcessPoolExecutor(4) as pool:
        results = list(pool.map(made, [(path, [(label, folder) for kind, label, folder in beside if kind == kind_of(path)]) for path in paths]))
    parts = []
    for kind in ZOOM:
        if these := [i for i, path in enumerate(paths) if kind_of(path) == kind]:
            parts.append(part(kind, [paths[i] for i in these], [results[i] for i in these]))
    im = Image.new("RGB", (max(one.width for one in parts), sum(one.height for one in parts)), GREY)
    y = 0
    for one in parts:
        im.paste(one, (0, y))
        y += one.height
    im.save(out / "sheet.png")
    rows = [{"picture": path.stem, "cleanup": name, "drawn_rows": drawn, "rows": len(cells), "columns": cells.shape[1], "color_count": colors, "skipped": "; ".join(left_out)} | met
            for path, (_, drawn, columns) in zip(paths, results) for name, (cells, colors, met, left_out) in columns.items()]
    with (out / "results.csv").open("w", newline="") as f:
        table = csv.DictWriter(f, list(dict.fromkeys(key for row in rows for key in row)))
        table.writeheader()
        table.writerows(rows)
    return rows


def beside(text):
    head, _, folder = text.partition("=")
    kind, _, label = head.partition(":")
    if kind not in ZOOM or not label or not Path(folder, "checks.json").is_file():
        raise argparse.ArgumentTypeError(f"{text}: give type:label=DIR, with a DIR that clean.py wrote")
    return kind, label, Path(folder)


def self_test():
    refuses_repo(p, "--out")
    assert skipped("overworld", "nearest") == ["Mirror the grid", "Set the head size"] and not skipped("overworld", "grid")
    with tempfile.TemporaryDirectory() as tmp:
        raws, old = Path(tmp, "raw"), Path(tmp, "old")
        raws.mkdir(), old.mkdir()
        rng, checks = np.random.default_rng(4), {}
        for kind, (cells, solid) in {"trainer": trainer_figure(72), "overworld": overworld_figure(37, 21)}.items():
            figure, mask = (drifting(one, 12, rng, kind == "overworld") for one in (cells, solid))
            raw = np.full((figure.shape[0] + 80, figure.shape[1] + 80, 3), (255, 0, 255), np.uint8)
            raw[40:-40, 40:-40][mask] = figure[mask]
            file = raws / f"01_model_{kind}_1.png"
            Image.fromarray(raw).save(file)
            stem, checks[file.stem] = clean(file, kind, old, preset("full", kind))
            checks[file.stem]["right_height"] = False  # as if the limits were others then
        (old / "checks.json").write_text(json.dumps(checks))
        newer = raws / "02_model_overworld_1.png"
        old_full = beside(f"overworld:old full={old}")
        assert in_all([*sorted(raws.glob("*.png")), newer], [old_full]) == sorted(raws.glob("*.png")), "a picture the old run lacks"
        rows = sheet(sorted(raws.glob("*.png")), [beside(f"overworld:old full={old}")], Path(tmp, "out"))
        assert [(row["cleanup"], row["rows"]) for row in rows if "overworld" in row["picture"]] == [
            ("old full", 31), ("drawn grid, standard", 32), ("nearest pixel", 32)], rows
        assert [row["cleanup"] for row in rows if "trainer" in row["picture"]] == ["drawn grid", "bent grid lines, standard", "nearest pixel"], rows
        assert all(row["height"] for row in rows), rows
        assert {row["drawn_rows"] for row in rows if "trainer" in row["picture"]} == {72}, rows
        assert Image.open(Path(tmp, "out/sheet.png")).width == 4 * WIDE and Path(tmp, "out/results.csv").is_file()
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--raw", type=Path, action="append")
    p.add_argument("--beside", type=beside, action="append", default=[])
    p.add_argument("--out", type=outside_repo)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    elif not (args.raw and args.out):
        p.error("--raw and --out are required")
    else:
        files = in_all([file for folder in with_hard(args.raw) for file in folder.glob("*.png")], args.beside)
        if not files:
            p.error("no pictures to show in --raw")
        sheet(files, args.beside, args.out)
