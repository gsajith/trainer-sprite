# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy"]
# ///
"""Build a mannequin per sprite type, the tag table and a sheet of each adult standing set.

  uv run build.py --examples DIR --out DIR
      writes mannequin-*.png (true size, and enlarged as *-x8.png), tags.csv and standing-*.png
  uv run build.py --self-test
      checks the sheet and the squeezing. measure.py --self-test checks the mannequins and color names
"""
import argparse, colorsys, csv
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

import sprites as s
from measure import BLACK, edges, runs, shades, standing, zones
from folders import outside_repo, refuses_repo

# Canvas side, lowest figure row, head rows and figure rows: the medians measure.py prints.
CANVAS = {"trainer": (80, 77, 19, 75), "overworld": (32, 30, 16, 28)}
# Light, middle and dark shade, colored line, black line. Each step is near the measured median: a
# trainer shade is 0.74 as light as the one before and its colored line 0.55 of the fill, an
# overworld shade 0.71 and its line 0.49.
GREYS = {"trainer": (208, 154, 114, 85, 0), "overworld": (208, 148, 105, 73, 0)}
ARM = {"trainer": 5, "overworld": 3}  # columns an arm takes, its outline included
PAPER = (150, 150, 150)


def squeeze(mask, rows):
    """A mask stretched or squeezed to a number of rows, columns by the same amount."""
    h, w = mask.shape
    ys, xs = (((np.arange(n) + 0.5) * m / n).astype(int) for n, m in ((rows, h), (max(1, round(w * rows / h)), w)))
    return mask[ys][:, xs]


def add_votes(votes, mask, middle):
    """Count a mask and its mirror image, with its middle on the middle of the votes."""
    left = round(votes.shape[1] / 2 - middle)
    votes[:, left:left + mask.shape[1]] += mask
    right = votes.shape[1] - left - mask.shape[1]
    votes[:, right:right + mask.shape[1]] += mask[:, ::-1]


def middle_of(mask):
    return np.where(mask)[1].mean() + 0.5


def two_legs(mask):
    return np.mean([len(runs(row)) == 2 for row in mask]) >= 0.5


def median_figure(kind, figures, chins):
    """Solid where at least half the set is, mirrored, with head, body and legs lined up separately.

    Only figures whose legs show count for the legs: a skirt or long coat would fill the gap.
    """
    side, _, head_rows, all_rows = CANVAS[kind]
    body_rows = all_rows - head_rows
    leg_rows = round(0.45 * body_rows) if kind == "trainer" else 3
    parts = {"head": np.zeros((head_rows, 2 * side)), "body": np.zeros((body_rows - leg_rows, 2 * side)),
             "legs": np.zeros((leg_rows, 2 * side))}
    counted = dict.fromkeys(parts, 0)
    for name, chin in chins.items():
        solid = figures[name][..., 3] > 0
        if kind == "trainer":
            head, below = squeeze(solid[:chin + 1], head_rows), squeeze(solid[chin + 1:], body_rows)
            # Line heads up on the face and bodies on the waist: raised hands and bags pull a mean aside.
            face = np.median(np.where(s.face_patch(figures[name])[2])[1]) + 0.5
            waist = np.median(np.where(below[round(0.35 * body_rows):round(0.5 * body_rows)])[1]) + 0.5
            middle = {"head": face * head_rows / (chin + 1), "body": waist, "legs": None}
        else:  # so few rows that squeezing would lose some: line up on the chin and on the feet
            head = np.pad(solid[:chin + 1], ((head_rows, 0), (0, 0)))[-head_rows:]
            below = solid[-body_rows:]
            middle = dict.fromkeys(parts, sum(s.centre(figures[name])) / 2 + 0.5)
        cut = {"head": head, "body": below[:-leg_rows], "legs": below[-leg_rows:]}
        for part, mask in cut.items():
            if part == "legs" and not two_legs(mask):
                continue
            counted[part] += 2
            add_votes(parts[part], mask, middle[part] or middle_of(mask))
    solid = np.concatenate([parts[p] >= 0.5 * counted[p] for p in parts])
    if kind == "trainer":  # a pixel that sticks out for a row or two is noise from the many poses
        solid[head_rows:] = ndimage.median_filter(solid[head_rows:], (9, 1), mode="nearest")
    labels, _ = ndimage.label(solid)
    solid = labels == np.bincount(labels[labels > 0]).argmax()
    cols = np.where(solid.any(axis=0))[0]
    print(f"{kind}: {counted['head'] // 2} figures, legs from {counted['legs'] // 2} of them")
    return solid[:, cols[0]:cols[-1] + 1], head_rows, all_rows - leg_rows


def paint(kind, solid, head_rows, hips):
    """One neutral color in the reference shades, on the sprite canvas."""
    light, middle, dark, line, black = GREYS[kind]
    h, w = solid.shape
    grey = np.full((h, w), light)
    xs = np.arange(w)
    for y in range(h):
        for a, b in runs(solid[y]):
            across = (xs[a:b] - a + 0.5) / (b - a)
            if kind == "trainer":  # lit from the top left
                grey[y, a:b] = np.select([across > 0.82, across > 0.6], [dark, middle], light)
            else:
                grey[y, a:b] = np.where(np.abs(across - 0.5) > 0.3, middle, light)
    shadow = 3 if kind == "trainer" else 1  # under the chin
    grey[head_rows:head_rows + shadow] = np.minimum(grey[head_rows:head_rows + shadow], dark)
    grey[head_rows - 1] = np.minimum(grey[head_rows - 1], middle)

    rgba = np.zeros((h, w, 4), np.uint8)
    rgba[..., 3] = solid * 255
    side, edge = edges(rgba)
    # Between arm and body, from below the shoulder to the hip.
    arm, top = ARM[kind], head_rows + (9 if kind == "trainer" else 4)
    for y in range(top, hips):
        a, b = runs(solid[y])[0]
        if b - a > 3 * arm:
            grey[y, a + arm - 1], grey[y, b - arm] = (line, black) if kind == "trainer" else (black, black)
    if kind == "trainer":
        grey[edge] = line
        grey[side["right"] | side["bottom"]] = black
    else:
        grey[edge] = black
    rgba[..., :3] = grey[..., None]
    rgba[~solid] = 0

    canvas_side, feet = CANVAS[kind][:2]
    canvas = np.zeros((canvas_side, canvas_side, 4), np.uint8)
    y, x = feet + 1 - h, (canvas_side - w) // 2
    canvas[y:y + h, x:x + w] = rgba
    return canvas


NAMES = ((15, "red"), (42, "orange"), (68, "yellow"), (165, "green"), (195, "teal"), (258, "blue"), (300, "purple"),
         (342, "pink"), (361, "red"))


def color_name(pixels):
    """A plain name for the commonest color area. Browns are dark or weak oranges."""
    area = shades(pixels)
    if area is None:
        return "black"
    solid = pixels[pixels[:, 3] > 0][:, :3]
    solid = solid[solid.max(axis=1) > BLACK]
    colors, counts = np.unique(solid, axis=0, return_counts=True)
    r, g, b = (float(v) / 255 for v in colors[counts.argmax()])
    if counts.sum() < 0.5 * (pixels[:, 3] > 0).sum():
        return "black"
    h, strength, value = colorsys.rgb_to_hsv(r, g, b)
    if strength < 0.16 or value < 0.25:
        return "white" if value > 0.8 else "grey" if value > 0.33 else "black"
    name = next(n for limit, n in NAMES if h * 360 < limit)
    if name in ("orange", "yellow", "red") and strength < 0.35 and value > 0.7:
        return "beige"
    return "brown" if name in ("orange", "red") and (value < 0.55 or name == "orange" and value < 0.75) else name


def tag_rows(examples, kind):
    marks = s.MARKS[kind]
    groups = {"adult standing": marks["standing"]} | (marks["left_out"] if kind == "trainer" else {})
    figures, chins = standing(examples, kind)
    lookup = {tag: {i: value for value, ids in values.items() for i in ids} for tag, values in marks["tags"].items()}
    for group, ids in groups.items():
        for name, sprite in (figures if group == "adult standing" else s.load(examples, kind, ids)).items():
            tags = {tag: lookup[tag].get(name, default) for tag, default in s.MARKS["default_tags"].items()}
            if group != "adult standing":
                tags["pose"] = group
            colors = {"top_color": "", "bottom_color": ""}
            if name in chins:
                zone = zones(sprite, chins[name])
                colors = {"top_color": color_name(zone["top"]), "bottom_color": color_name(zone["bottoms"])}
            yield {"type": kind, "id": name, "standing_set": "yes" if group == "adult standing" else "no",
                   **tags, **colors, "height": len(sprite), "width": sprite.shape[1]}


def picture(rgba, zoom):
    im = Image.fromarray(rgba)
    return im.resize((im.width * zoom, im.height * zoom), Image.NEAREST)


def sheet(kind, figures, chins, mannequin):
    """The standing set at one zoom, feet on a line, with a tick beside each chin. Mannequin first."""
    zoom, cell = (3, (196, 262)) if kind == "trainer" else (4, (124, 142))
    columns = 10 if kind == "trainer" else 16
    ys, xs = np.where(mannequin[..., 3] > 0)
    tiles = [("mannequin", mannequin[ys.min():ys.max() + 1, xs.min():xs.max() + 1], CANVAS[kind][2] - 1)]
    tiles += [(name, figures[name], chin) for name, chin in chins.items()]
    im = Image.new("RGB", (columns * cell[0], -(-len(tiles) // columns) * cell[1]), PAPER)
    draw = ImageDraw.Draw(im)
    for i, (name, sprite, chin) in enumerate(tiles):
        big = picture(sprite, zoom)
        x, y = i % columns * cell[0] + (cell[0] - big.width) // 2, (i // columns + 1) * cell[1] - big.height - 4
        im.paste(big, (x, y), big)
        draw.line((x - 8, y + (chin + 1) * zoom, x - 2, y + (chin + 1) * zoom), fill="yellow")
        draw.text((i % columns * cell[0] + 4, i // columns * cell[1] + 2), name, fill="black", font_size=12)
    return im


def main(examples, out):
    out.mkdir(parents=True, exist_ok=True)
    rows = []
    for kind in s.CELL:
        figures, chins = standing(examples, kind)
        mannequin = paint(kind, *median_figure(kind, figures, chins))
        picture(mannequin, 1).save(out / f"mannequin-{kind}.png")
        picture(mannequin, 8).save(out / f"mannequin-{kind}-x8.png")
        sheet(kind, figures, chins, mannequin).save(out / f"standing-{kind}.png")
        rows += tag_rows(examples, kind)
    with (out / "tags.csv").open("w", newline="") as f:
        table = csv.DictWriter(f, rows[0], lineterminator="\n")
        table.writeheader()
        table.writerows(rows)


def self_test():
    refuses_repo(p, "--out")

    # Half the rows and columns of a figure with one leg longer than the other.
    mask = np.ones((8, 4), bool)
    mask[4:, 2:] = False
    assert squeeze(mask, 4).tolist() == [[True, True]] * 2 + [[True, False]] * 2

    # The mannequin comes first, then each sprite with its feet on the line and a tick under its chin.
    red, zoom, (wide, tall) = (255, 0, 0), 3, (196, 262)
    figure, canvas = np.full((40, 10, 4), (*red, 255), np.uint8), np.zeros((80, 80, 4), np.uint8)
    canvas[3:78, 30:50] = 0, 0, 255, 255
    page = sheet("trainer", {"1.1": figure}, {"1.1": 9}, canvas)
    left, feet = wide + (wide - 10 * zoom) // 2, tall - 4
    assert page.size == (10 * wide, tall) and page.getpixel((wide // 2, feet - 1)) == (0, 0, 255)
    corners = [(left, feet - 40 * zoom), (left + 10 * zoom - 1, feet - 1)]
    assert [page.getpixel(at) for at in corners] == [red, red] and page.getpixel((left, feet)) == PAPER
    assert page.getpixel((left - 5, feet - 30 * zoom)) == (255, 255, 0), "the tick isn't under the chin"
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--examples", type=Path)
    p.add_argument("--out", type=outside_repo)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    elif not (args.examples and args.out):
        p.error("--examples and --out are needed")
    else:
        main(args.examples, args.out)
