# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy"]
# ///
"""Count cleaned sprites against the reference style, and show them beside raw and an earlier cleanup.

  uv run score.py --run DIR --before OLD --cleaned NEW --examples DIR --marks CSV [--marks CSV] --eyes CSV
                  --trainer a,b --overworld a,b --models a,b,c --out DIR
      writes DIR/results.csv with a row per picture of --models, prints how many pictures of the models
      in --trainer and --overworld pass each rule, and writes DIR/<type>.png for those models: references,
      then raw, OLD and NEW for each picture, at one zoom per drawn pixel. Then
      DIR/grid-<type>-<folder>.png shows the sprites of all --models in OLD and in NEW
  uv run score.py --self-test

--run holds raw/, OLD/ and NEW/, the last two written by clean.py. --marks are tables of results.py, for
the heads high marked by eye on the raw figures. --eyes says by eye whether a trainer still has both
eyes: columns picture and eyes, yes or no.
"""
import argparse, csv, json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from folders import outside_repo, refuses_repo
from pictures import words
from shade import BLACK, COLORS, NO_SKIN, SKIN, edge_sides, hue_and_strength
from sheets import EXAMPLES, GAP, GREY, HEAD, MOST_BYTES, grid, raw_tile, size, sprite_tile
from snap import DARK

# The middle 80% of the references, but a trainer's edge may be all black, as the standard cleanup makes it.
# The reference trainers are 39.1 to 68.1% black.
BLACK_SHARE = {"trainer": (0.391, 1), "overworld": (0.487, 0.977)}
OFF_STEP = 0.05
RATIO = 0.05  # how far width / height may move from raw
HEADS = 0.2  # how far a trainer's heads high may move from raw
ACROSS = 4  # pictures side by side on a sheet
RULES = {"trainer": ("skin", "outline", "colors", "ratio", "heads", "eyes"),
         "overworld": ("skin", "outline", "colors", "ratio", "pupils")}


def black_share(sprite):
    """Share of the edge pixels that are black."""
    edge = np.any(list(edge_sides(sprite).values()), axis=0)
    return float((sprite[..., :3].max(axis=-1) <= BLACK)[edge].mean())


def skin_shades(sprite, head_rows, kind):
    """How light each skin shade of the face and neck is against the lightest, from light to dark.

    Counts every color there with a skin hue at most 9 degrees redder than the skin, a strength near the
    skin's and 3 pixels or more, whatever it touches. So a lens or a lock of hair in such a color counts too, down to the limit the cleanup has for skin.
    """
    middle = np.flatnonzero((sprite[:head_rows, :, 3] > 0).any(axis=0)).mean()
    across = np.abs(np.arange(sprite.shape[1]) - middle) < 0.25 * head_rows
    part = sprite[int(np.ceil(0.6 * head_rows)):head_rows + 2, across]  # two rows of neck
    colors, counts = np.unique(part[part[..., 3] > 0][:, :3], axis=0, return_counts=True)
    found = [(count, color.mean(), *hue_and_strength(color.astype(float)))
             for color, count in zip(colors, counts) if count >= 3 and color.max() > BLACK]
    found = [shade for shade in found if shade[2] is not None and 8 < shade[2] < 38]
    if not found:
        return []
    _, _, hue, strength = max(found)
    light = np.sort([light for _, light, own_hue, own in found if 0.6 * strength < own < strength + 0.35 and hue - own_hue < 9])[::-1]
    return [round(float(v), 3) for v in light / light[0] if v >= NO_SKIN * SKIN[kind][-1]]


def on_ladder(shades, kind):
    return bool(shades) and all(min(abs(shade - step) for step in SKIN[kind]) <= OFF_STEP for shade in shades)


def matching_pupils(sprite, middle, eyes):
    """Whether both pupils are the same dark block, with something lighter on both sides of each."""
    inner = int(middle + eyes["gap"])
    rows, wide = np.s_[eyes["top"]:eyes["top"] + eyes["height"]], eyes["width"]
    light = sprite[rows, :, :3].max(axis=-1).astype(int)
    right, left = light[:, inner:inner + wide], light[:, 2 * middle - inner - wide:2 * middle - inner][:, ::-1]
    beside = light[:, [inner - 1, inner + wide, 2 * middle - inner - wide - 1, 2 * middle - inner]]
    return bool((right == left).all() and right.max() < DARK and beside.mean(axis=0).min() - right.mean() >= 20)


def score(canvas, kind, checks, raw_heads, eyes):
    """Every rule for one sprite on its canvas. raw_heads and eyes are marks made by eye."""
    ys, xs = np.where(canvas[..., 3] > 0)
    figure = canvas[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    tall = len(figure)
    if kind == "trainer":  # the chin's row in the raw figure, counted in the rows that are left
        head = int(np.searchsorted(checks["rows_kept"], checks["drawn"][1] / raw_heads))
    else:
        head = checks["head"] or round(tall / 1.8)
    shades, share = skin_shades(figure, head, kind), black_share(figure)
    colors = len(np.unique(figure[figure[..., 3] > 0], axis=0))
    row = {"skin_shades": " ".join(map(str, shades)), "black_share": round(share, 3), "colors": colors,
           "ratio_error": checks["ratio_error"], "raw_heads": raw_heads, "heads": round(tall / head, 2),
           "right_skin": on_ladder(shades, kind), "right_outline": BLACK_SHARE[kind][0] <= share <= BLACK_SHARE[kind][1],
           "right_colors": colors <= COLORS, "right_ratio": abs(checks["ratio_error"]) <= RATIO}
    if kind == "trainer":
        return row | {"right_heads": abs(tall / head - raw_heads) <= HEADS, "right_eyes": eyes}
    found = checks["eyes"]
    return row | {"right_pupils": bool(found) and matching_pupils(canvas[ys.min():], canvas.shape[1] // 2, found)}


def sheet(kind, run, before, cleaned, examples, stems, checks, rows):
    """References on top, then raw, before and now for each picture."""
    file, side, zoom = EXAMPLES[kind]
    font, small = ImageFont.load_default(18), ImageFont.load_default(14)
    blocks = []
    for stem in stems:
        drawn = {"drawn_rows": checks[stem]["drawn"][1]}
        sprites = [sprite_tile(run / name, stem, side, zoom) for name in (before, cleaned)]
        blocks.append([raw_tile(run, stem, drawn, checks[stem]["raw_box"], zoom), *(s.crop(s.getbbox()) for s in sprites)])
    wide = [max(block[c].width for block in blocks) + GAP for c in range(3)]
    lines = [range(i, min(i + ACROSS, len(blocks))) for i in range(0, len(blocks), ACROSS)]
    tall = [max(tile.height for i in line for tile in blocks[i]) for line in lines]
    top = HEAD + side * zoom + 2 * GAP
    im = Image.new("RGB", (max(ACROSS * (sum(wide) + 2 * GAP), 6 * (side * zoom + GAP)) + GAP, top + sum(tall) + len(tall) * (3 * HEAD)), GREY)
    pen = ImageDraw.Draw(im)
    pen.text((GAP, 5), f"References, then per picture: raw, cleaned before, cleaned now. All at {zoom} screen pixels per drawn pixel.",
             fill="white", font=font)
    references = Image.open(examples / file).convert("RGB")
    for i in range(6):
        tile = references.crop((i * side, 0, (i + 1) * side, side)).resize((side * zoom, side * zoom), Image.Resampling.NEAREST)
        im.paste(tile, (GAP + i * (side * zoom + GAP), HEAD))
    y = top
    for line, height in zip(lines, tall):
        pen.line((0, y, im.width, y), fill=(90, 90, 90), width=2)
        for place, i in enumerate(line):
            x = GAP + place * (sum(wide) + 2 * GAP)
            photo, model, _, n = stems[i].split("_")
            missed = [rule for rule in RULES[kind] if not rows[stems[i]][f"right_{rule}"]]
            pen.text((x, y + 6), f"photo {photo}  {model} {n}", fill="yellow", font=font)
            pen.text((x, y + 32), "misses: " + ", ".join(missed) if missed else "all rules pass", fill="white", font=small)
            pen.text((x, y + 46), words(photo), fill="yellow", font=small)
            for tile, width in zip(blocks[i], wide):
                im.paste(tile, (x, y + 2 * HEAD + height - tile.height), tile)
                x += width
        y += height + 3 * HEAD
    return im


def grids(kind, run, folders, models, photos):
    """The sprites of every model in each folder, at one zoom that keeps each file under MOST_BYTES."""
    for zoom in range(EXAMPLES[kind][2], 0, -1):
        pages = {name: grid(kind, "cleaned", dict.fromkeys(models, run), photos, {run: name}, zoom, None) for name in folders}
        if all(size(page) < MOST_BYTES for page in pages.values()):
            return pages


def marked(files, column, key):
    """One hand-marked column of these tables, by picture."""
    marks = {}
    for file in files:
        with file.open() as f:
            marks |= {key(row): row[column] for row in csv.DictReader(f) if row[column]}
    return marks


def self_test():
    refuses_repo(p, "--out")
    ink, skin = (16, 16, 24), np.array((240, 180, 120))

    def canvas(steps, edge=ink):
        """A 20 by 40 figure on an 80 canvas: an edge, and a face with a row of each of these shades under it."""
        out = np.zeros((80, 80, 4), np.uint8)
        out[38:78, 30:50] = (*edge, 255)
        out[39:77, 31:49, :3] = (60, 90, 160)
        out[40:48, 35:45, :3] = skin
        for i, step in enumerate(steps):
            out[46 + i, 35:45, :3] = skin * step
        return out

    checks = {"rows_kept": list(range(40)), "drawn": [20, 40], "ratio_error": 0.01}
    good = score(canvas((0.78, 0.62)), "trainer", checks, 4.0, True)
    assert good["right_skin"] and len(good["skin_shades"].split()) == 3, good
    assert good["heads"] == 4 and good["right_heads"] and good["right_outline"], good
    assert not score(canvas((0.9, 0.62)), "trainer", checks, 4.0, True)["right_skin"], "a shade between two steps"
    deep = canvas(())
    deep[39:43, 35:45, :3] = deep[47:49, 35:45, :3] = skin * 0.88
    assert not score(deep, "trainer", checks, 4.0, True)["right_skin"], "a deep shadow, in a color the hair has too"
    deep[48:50, 35:45, :3] = skin * 0.3
    assert min(map(float, score(deep, "trainer", checks, 4.0, True)["skin_shades"].split())) > 0.8, "a beard is no skin"
    assert not score(canvas(()), "trainer", checks | {"ratio_error": -0.06}, 4.0, True)["right_ratio"]
    # Rows that went from the head make it smaller, so the figure is more heads high.
    lost = score(canvas(()), "trainer", checks | {"rows_kept": [0, 1, 2, 3, *range(9, 45)], "drawn": [20, 45]}, 4.5, True)
    assert lost["heads"] > 4.7 and not lost["right_heads"], lost

    assert not score(canvas((), (60, 90, 160)), "trainer", checks, 4.0, True)["right_outline"], "an edge without black"
    assert black_share(canvas(())) == 1 and black_share(canvas((), (60, 90, 160))) == 0
    side = canvas(())
    side[38:78, 30] = (60, 90, 160, 255)
    assert 0.6 < black_share(side) < 0.7, "one long side of a figure is a third of its edge"

    face, eyes = np.zeros((32, 32, 4), np.uint8), {"top": 8, "height": 2, "gap": 2, "width": 2}
    face[:, 6:26] = (*skin, 255)
    face[8:10, 18:20, :3] = face[8:10, 12:14, :3] = ink
    assert matching_pupils(face, 16, eyes)
    half = face.copy()
    half[8, 12, :3] = skin
    assert not matching_pupils(half, 16, eyes), "half of one pupil is gone"
    face[8:10, 14:18, :3] = ink
    assert not matching_pupils(face, 16, eyes), "pupils that run into each other"
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for name in ("--run", "--examples", "--eyes"):
        p.add_argument(name, type=Path)
    p.add_argument("--out", type=outside_repo)
    p.add_argument("--marks", type=Path, action="append")
    p.add_argument("--before")
    p.add_argument("--cleaned")
    for name in ("--trainer", "--overworld", "--models"):
        p.add_argument(name, type=lambda v: v.split(","))
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
        raise SystemExit
    if missing := [name for name, value in vars(args).items() if value is None]:
        p.error(f"missing: {', '.join(missing)}")
    checks = json.loads((args.run / args.cleaned / "checks.json").read_text())
    raw_heads = marked(args.marks, "raw_heads", lambda r: "_".join((r["photo"], r["model"].split("/")[1], r["type"], r["try"])))
    eyes = marked([args.eyes], "eyes", lambda r: r["picture"])
    args.out.mkdir(parents=True, exist_ok=True)
    rows = {}
    for stem in sorted(checks, key=lambda s: (s.split("_")[2], args.models.index(s.split("_")[1]), s)):
        kind = stem.split("_")[2]
        sprite = np.asarray(Image.open(args.run / args.cleaned / f"{stem}.png").convert("RGBA"))
        rows[stem] = score(sprite, kind, checks[stem], float(raw_heads[stem]), {"yes": True, "no": False}.get(eyes.get(stem), ""))
    fields = list(dict.fromkeys(field for row in rows.values() for field in row))
    with (args.out / "results.csv").open("w", newline="") as f:
        table = csv.DictWriter(f, ["picture", *fields])
        table.writeheader()
        table.writerows({"picture": stem, **row} for stem, row in rows.items())
    for kind in RULES:
        stems = [stem for model in getattr(args, kind) for stem in rows if stem.split("_")[1:3] == [model, kind]]
        for rule in RULES[kind]:
            missed = [stem for stem in stems if rows[stem][f"right_{rule}"] is not True]
            print(f"{kind} {rule}: {len(stems) - len(missed)} of {len(stems)}", *missed)
        sheet(kind, args.run, args.before, args.cleaned, args.examples, stems, checks, rows).save(args.out / f"{kind}.png")
        photos = sorted({stem.split("_")[0] for stem in rows})
        for name, page in grids(kind, args.run, (args.before, args.cleaned), args.models, photos).items():
            page.save(args.out / f"grid-{kind}-{name}.png")
