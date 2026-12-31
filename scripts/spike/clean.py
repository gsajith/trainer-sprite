# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==13.0.0", "numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Turn raw model images into true low-resolution sprites.

  uv run clean.py --raw DIR --out DIR [--models a,b]
      writes DIR/*.png and DIR/checks.json, exits 1 if a figure's height or proportions are off
      with the standard cleanup, the one the Match page uses
  uv run clean.py --raw DIR --out DIR --full [--models a,b]
      a trainer keeps 68 to 78 rows and loses the black on its lit edges.
      An overworld figure keeps at most 31 rows and gets its face repaired
  uv run clean.py --raw DIR --out DIR --light [--models a,b]
      the background goes, each drawn block becomes one pixel, and nothing else changes. A figure
      that doesn't fit the canvas is saved at its own size and named, with exit code 1
  uv run clean.py ... [--full | --light] --no-outline --merge --distance 20
      every step of steps.json has a flag that switches it on or off, from the standard set or the one named.
      A step whose needs are off is left out
  uv run clean.py --self-test
      checks the steps on synthetic figures

Order matters: key, make the figure small, repair the face, then set shades, colors and outline. The standard
trainer has its colors limited before the shades are set, and once more after the outline. The first time goes by
the figure as it was drawn, so the rows and columns that go can't change which colors stay.
Nothing interpolates, because every blended pixel would become a color of its own.

A figure keeps the height the model drew, or goes to the nearest one allowed. It is
read on the grid the model drew it on, then loses or repeats whole rows and columns. A trainer
keeps its pose and proportions. The standard one loses no lines in the face, unless the model drew it in over
FACE_LARGER times the rows, and in the full cleanup the face loses lines last. An overworld figure loses mirrored
pairs of columns, with the head and the body at the reference sprites' proportions. snap.py and
face.py hold those steps, and shade.py the shades and the outline.
"""
import argparse, io, json, math
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import NamedTuple

import numpy as np
from PIL import Image
from scipy import ndimage

from face import CARRIED, find_chin, look, repair
from folders import outside_repo, refuses_repo
from shade import INK, SKIN as SKIN_STEPS, face_box, face_skin, keep_lit, ladder, outline, same_material, settle_skin
from snap import DARK, Eyes, bend, face_weight, fit, free_lines, own_colors, read_blocks, reduce, resize, snap, snap_freely, spread, RARITY, SHADES

MAX_RATIO_ERROR = 0.05  # how far width / height may move from the raw figure
TINT = 45  # how much magenta or green marks a pixel as background, unless it is on a thing of that tint (own_tint)
PURE = 0.62  # of the key's own share of tint in its brightest channel. The key darkened by an outline has more, most purple or green cloth less
OWN = 600  # pixels a thing of the key's tint has at least. What shows dully through a bag's handles is smaller
SPECK = 0.05  # of one person's pixels. A piece this small is no figure
ROOM = 3  # tries at fewer colors for the figure, each one less, before the outline's colors go too
MANY = 256  # more colors than this are cut to this many first, or the color steps, which compare each with each, take minutes
TOO_MANY = 4000  # the same for merging near-identical colors, which is quicker, on any size but the drawn grid
ENOUGH = 150  # pixels to read of a cell for its most common color
GRIDS = ("grid", "bent")  # sizes that make one pixel of each block the model drew
# How far apart the channels of a near-grey color may be: this share of the brightest one, and at least and at most so much.
# Off-white cloth and a black suit are within it. Cream, dark brown hair and dark green cloth are not.
NEAR_GREY, DULL = 0.16, (4, 18)
FACE_LARGER = 1.1  # most that a face left whole may gain on the rest of the figure
FACE_COLORS = 15  # how many more pixels one in the face counts for when colors go
LIGHTNESS = 0.9  # what a step in lightness counts against one in hue when colors are chosen together: shades of a thing may go first


class NoFigure(ValueError):
    """Nothing is left of the picture once the background goes."""


class Canvas(NamedTuple):
    width: int
    height: int
    feet: int  # lowest figure row
    limits: tuple[int, int]  # fewest and most rows that pass


HEADS_HIGH = (1.6, 2.1)  # overworld figures drawn in this range keep their proportions
HEAD_SHARE = 16 / 29  # head rows of all rows on the reference overworld sprites

CANVASES = {
    "trainer": Canvas(80, 80, 77, (76, 80)),
    "overworld": Canvas(32, 32, 30, (26, 32)),
}


LISTED = json.loads(Path(__file__).with_name("steps.json").read_text())
STEPS = LISTED["steps"]


def preset(name, kind):
    """The settings of "raw", "light", "full" or "standard" for this sprite type: a value per step, and the numbers."""
    if name == "standard":
        return preset("raw", kind) | LISTED["standard"][kind]
    settings = {}
    for step in STEPS:
        settings[step["name"]] = step["preset"][name] if "options" in step else name in step["presets"]
        settings |= {number["name"]: number[kind][1] for number in step.get("numbers", ())}  # least, usual, most
    return settings | {"inside": True}


def usable(settings, kind):
    """The settings with every step off that isn't for this sprite type or whose needs are off."""
    settings = dict(settings)

    def met(need):
        name, _, values = need.partition("=")
        return settings[name] in values.split("|") if values else settings[name]

    for step in STEPS:  # in the order they run, so a need is settled before what needs it
        if "options" in step:
            if any(option["name"] == settings["size"] and kind not in option.get("kinds", (kind,)) for option in step["options"]):
                settings["size"] = "grid"  # the bent grid is for trainers
        elif kind not in step.get("kinds", (kind,)) or not all(map(met, step.get("needs", ()))):
            settings[step["name"]] = False
    return settings


def own_tint(rgb, dist, tint, share):
    """Where a thing on the figure has the key's tint itself, such as a purple ball on magenta.

    Background holds the key itself, blends of it are thin and beside it, and dull bits of it in a gap are small or pure.
    share is how much of the key's brightest channel is tint. A thing nearly as vivid as the key can't be told from it.
    """
    own = ((dist < 90) | (tint > TINT)) & ~ndimage.binary_dilation(dist < 45, iterations=3)
    labels, _ = ndimage.label(ndimage.binary_dilation(own, iterations=5))  # shades of one thing are a few pixels apart
    labels[~own] = 0
    sizes, tints, brightest = (np.bincount(labels.ravel(), of) for of in (None, tint.ravel(), rgb.max(axis=2).ravel()))
    whole = (sizes >= OWN) & (tints < PURE * share * brightest)
    whole[0] = False  # what isn't own
    return whole[labels]


def figures(rgb, people=1):
    """Which separate figure each pixel is of, 0 for none, the numbers of the figures from the largest down, and the background's
    color and how even it is at the border.

    The key is read from the border: models miss the exact hex. people is how many there are in the picture.
    """
    border = np.concatenate([rgb[:8].reshape(-1, 3), rgb[-8:].reshape(-1, 3),
                             rgb[:, :8].reshape(-1, 3), rgb[:, -8:].reshape(-1, 3)])
    key = np.median(border, axis=0)
    dist = np.abs(rgb.astype(int) - key).max(axis=2)
    # The magenta or green we asked for goes anywhere, such as between arm and body, but not off
    # a thing of that tint. Any other background the model chose may also be skin or a shirt,
    # so only what touches the image edge goes.
    r, g, b = key
    asked_for = min(r, b) - g > 90 or g - max(r, b) > 90
    near = dist < (90 if asked_for else 28)
    if asked_for:  # blends of the key and the outline are further off, but keep its tint
        red, green, blue = np.moveaxis(rgb.astype(int), 2, 0)
        tint = np.minimum(red, blue) - green if g < r else green - np.maximum(red, blue)
        share = (min(r, b) - g if g < r else g - max(r, b)) / key.max()
        near = (near | (tint > TINT)) & ~own_tint(rgb, dist, tint, share)
    if not asked_for:
        labels, _ = ndimage.label(near)
        edge = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
        near = np.isin(labels, edge[edge > 0])
    flat = float((np.abs(border.astype(int) - key).max(axis=1) < 28).mean())
    # Gaps of a few pixels are joined.
    labels, n = ndimage.label(ndimage.binary_dilation(~near, iterations=3))
    labels[near] = 0
    if n == 0:
        return labels, [], key, flat
    sizes = ndimage.sum(~near, labels, range(1, n + 1))
    order = np.argsort(-sizes, kind="stable")
    # Specks are no figures. They would move the crop. The largest figure can be several people, so for a group more pieces pass.
    return labels, 1 + order[sizes[order] > SPECK * sizes.max() / people], key, flat


def key_background(rgb):
    """True where the largest figure is, the background color, how even that is, and how many other figures there are."""
    labels, order, key, flat = figures(rgb)
    return labels == order[0] if len(order) else np.zeros(labels.shape, bool), key, flat, max(0, len(order) - 1)


def touched(mask):
    """The edges of the picture that the figure reaches. What it had beyond them was never drawn."""
    return [name for name, line in (("top", mask[0]), ("bottom", mask[-1]), ("left", mask[:, 0]), ("right", mask[:, -1])) if line.any()]


def crop(rgba):
    ys, xs = np.where(rgba[..., 3] > 0)
    return rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def in_range(rows, head):
    """Whether a figure of this many rows with a head of this many needs no resize."""
    return HEADS_HIGH[0] <= round(rows / head, 1) <= HEADS_HIGH[1]


def kept_height(tall, settings):
    """The drawn rows, or the nearest number that the resize step allows."""
    return int(np.clip(tall, settings["fewest"], max(settings["fewest"], settings["most"]))) if settings["resize"] else tall


def overworld(rgb, mask, settings=None):
    """The figure cut to the sprite's size, its centre column, and what was found and done.

    A figure drawn at a size and with a head that pass keeps every row. It keeps every column too,
    unless its proportions then miss the limit: a centre column counts as two, one per half.
    """
    ys, xs = np.where(mask)
    box = np.s_[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    settings = settings or preset("full", "overworld")
    drawn, eyes = snap(rgb[box], mask[box], read_blocks if settings["shades"] else own_colors)
    chin, canvas = find_chin(drawn, eyes), CANVASES["overworld"]
    face = look(drawn, eyes, chin) if chin else None
    tall = len(drawn.cells)
    keeps_head = bool(chin) and (not settings["heads"] or in_range(tall, chin))
    figure = crop(drawn.cells).shape[1]
    height, width = mask[box].shape

    def sized(rows):
        """Rows of the head, columns in the raw proportions, and columns to make, for a figure of this many rows."""
        head = None
        if chin:  # the closest whole row that is in range
            wanted = chin * rows / tall if keeps_head else rows * HEAD_SHARE
            heads = [h for h in range(1, rows) if in_range(rows, h) or not settings["heads"]]
            head = min(heads, key=lambda h: abs(h - wanted))
        scale = head / chin if chin and not keeps_head else rows / tall
        # The body gets the head's width, so hair that hangs past the chin does not break there.
        right = width / height * tall * scale  # columns of the figure in the raw proportions
        per_figure = drawn.cells.shape[1] / figure  # with the empty columns beside a bag
        every = 2 * math.ceil(drawn.middle)
        wide = right * per_figure if settings["ratio"] else every * scale
        if keeps_head and rows == tall and abs(every / (right * per_figure) - 1) <= MAX_RATIO_ERROR:
            wide = every
        return head, right, wide

    wanted_rows = rows = kept_height(tall, settings)
    head, right, wide = sized(rows)
    while settings["resize"] and 2 * round(wide / 2) > canvas.width and rows > 2:
        rows -= 1
        head, right, wide = sized(rows)

    def made(wide):
        small = resize(drawn, eyes, chin, head, rows - head, wide) if chin else (reduce(drawn, rows, wide),)
        return crop(small[0].cells).shape[1] / right - 1, small

    error, small = made(wide)
    if settings["ratio"] and abs(error) > MAX_RATIO_ERROR:  # a pair of columns less or more can come closer
        error, small = min([(error, small), *(made(other) for other in (wide - 2, wide + 2) if 2 <= 2 * round(other / 2) <= canvas.width)],
                           key=lambda one: abs(one[0]))
    return repair(*small, face) if chin and settings["face"] else small[0], face and face.skin.astype(float), {
        "drawn": [drawn.cells.shape[1], tall], "chin": chin and round(chin / tall, 4), "head": head,
        "resized": bool(chin) and not keeps_head, "eyes": small[1]._asdict() if chin else None,
        "ratio_error": round(error, 4), "wanted_rows": wanted_rows,
    }


def trainer(rgb, mask, settings=None, kind="trainer"):
    """The figure at one cell per drawn block, smaller or larger only when it doesn't fit, and what was found."""
    drawn, kept, found = trainer_drawn(rgb, mask, settings, kind)
    return drawn[kept], found


def trainer_drawn(rgb, mask, settings=None, kind="trainer"):
    """The figure as it was drawn, the rows and columns of it to keep, and what was found.

    An overworld figure that isn't mirrored goes this way too.
    """
    settings = settings or preset("full", kind)
    ys, xs = np.where(mask)
    top, left = ys.min(), xs.min()
    box = np.s_[top:ys.max() + 1, left:xs.max() + 1]
    drawn, lines, canvas = np.dstack([rgb[box], mask[box] * np.uint8(255)]), {}, CANVASES[kind]
    height, width = mask[box].shape
    widest_fits, wanted_rows = max(1, int(canvas.width * height / width)), None  # rows of a figure as wide as the canvas
    if settings["size"] in GRIDS:
        rows, columns = free_lines(rgb[box], mask[box])
        between = bend(rgb[box], mask[box], rows, columns) if settings["size"] == "bent" else (rows, columns)
        drawn = (read_blocks(rgb[box], mask[box], *between, rarity=RARITY if kind == "trainer" else 0) if settings["shades"]
                 else own_colors(rgb[box], mask[box], *between))
        # The outermost lines can leave a row or a column with too little of the figure in it.
        used = [np.flatnonzero(drawn[..., 3].any(axis=axis)) for axis in (1, 0)]
        rows, columns = (lines[on[0]:on[-1] + 2] for lines, on in zip((rows, columns), used))
        lines = {"rows": (rows + top).tolist(), "columns": (columns + left).tolist()}  # in raw pixels, before they bend
        drawn = crop(drawn)
    elif settings["size"] != "none":
        if settings["inside"] and settings["resize"]:
            wanted_rows = kept_height(drawn_rows(rgb[box], mask[box]), settings)
            rows = min(wanted_rows, widest_fits)
            size = rows, min(canvas.width, max(1, round(rows * width / height)))
        else:
            size = target(settings, canvas, height, width)
            wanted_rows = kept_height(size[0], settings)
        drawn = shrink(drawn, *size, settings["size"])
    if settings["shades"] and settings["size"] not in GRIDS:
        drawn = few_enough(drawn, SHADES)
    tall, wide = drawn.shape[:2]
    if wanted_rows is None:
        wanted_rows = kept_height(tall, settings)
    rows, widest = (min(wanted_rows, widest_fits), canvas.width) if settings["resize"] else (tall, math.inf)
    if settings["ratio"]:
        # Drawn blocks aren't quite square. A column is worth more than the last percent of the proportions.
        right = rows * width / height
        slack = 0.8 * MAX_RATIO_ERROR
        columns = min(int(np.clip(wide, math.ceil(right * (1 - slack)), max(right * (1 + slack), 1))), widest)
    else:
        columns = max(1, min(round(wide * rows / tall), widest))
    if settings["size"] != "none":
        down, across, small, most = np.arange(tall), np.arange(wide), drawn, round(FACE_LARGER * rows)
        if settings["whole"] and tall > most:  # the face goes down with the rest until it may be left whole
            small, down, across = fit(drawn, most, min(wide, round(FACE_LARGER * columns)))
        _, *last = fit(small, rows, columns, face_box(small) if settings["whole"] else None)
        down, across = down[last[0]], across[last[1]]
    else:  # hundreds of pixel lines, so every so many are kept
        down, across = spread(rows, tall), spread(columns, wide)
    return drawn, np.ix_(down, across), {
        "drawn": [wide, tall], "rows_kept": down.tolist(), **lines,
        "ratio_error": round(len(across) / len(down) / (width / height) - 1, 4), "wanted_rows": wanted_rows}


def drawn_rows(rgb, mask):
    """How many rows the model drew. The outermost lines can leave a row with too little of the figure in it."""
    rows, columns = free_lines(rgb, mask)
    filled = np.add.reduceat(np.add.reduceat(mask[:rows[-1], :columns[-1]].astype(int), rows[:-1], axis=0), columns[:-1], axis=1)
    used = np.flatnonzero((filled > np.outer(np.diff(rows), np.diff(columns)) / 2).any(axis=1))
    return int(used[-1] - used[0] + 1)


def target(settings, canvas, tall, wide):
    """Rows and columns of a plain resize, in the raw figure's proportions."""
    if settings["inside"]:
        scale = min(canvas.height / tall, canvas.width / wide)
        return max(1, int(tall * scale + 1e-6)), max(1, int(wide * scale + 1e-6))
    return settings["rows"], max(1, round(wide * settings["rows"] / tall))


def shrink(rgba, rows, columns, how):
    """The raw figure at this size without looking for its grid. A cell is clear when the figure fills half of it or less."""
    tall, wide = rgba.shape[:2]
    if how == "nearest":
        return rgba[spread(rows, tall)][:, spread(columns, wide)]
    lines = [np.linspace(0, n, count + 1).round().astype(int) for n, count in ((tall, rows), (wide, columns))]
    solid = rgba[..., 3] > 0
    if how == "common":
        return own_colors(rgba[..., :3], solid, *lines, rim=0, enough=ENOUGH)

    def summed(part):
        return np.add.reduceat(np.add.reduceat(part, lines[0][:-1], axis=0), lines[1][:-1], axis=1)

    filled, out = summed(solid.astype(float)), np.zeros((rows, columns, 4), np.uint8)
    drawn = filled > summed(np.ones(solid.shape)) / 2
    out[drawn, :3] = np.round(summed(rgba[..., :3] * solid[..., None].astype(float))[drawn] / filled[drawn][:, None])
    out[drawn, 3] = 255
    return out


def style(rgba, kind, skin=None, settings=None, kept=..., faces=None):
    """The colors and the outline: with the full settings the reference sprites', in at most the colors of the limit step.

    With kept, rgba is the figure as it was drawn, and kept the rows and columns of it that make the sprite.
    faces says which cells of rgba are faces, and then skin is the colors of all their skins, one per row.
    """
    settings = settings or preset("full", kind)
    if not any(settings[step] for step in ("merge", "ladder", "skin", "limit", "outline", "lit")):
        return rgba[kept]
    early, together = settings["limit"] and settings["early"], settings["together"]
    drawn = few_enough(rgba) if early else rgba
    rgba = drawn[kept]

    def merged(cells):
        return merge_near(cells, settings["distance"]) if settings["merge"] else cells

    if settings["merge"] and not early:
        rgba = merged(rgba if settings["size"] in GRIDS else few_enough(rgba, at=TOO_MANY))
        if not any(settings[step] for step in ("ladder", "skin", "limit", "outline", "lit")):
            return rgba
    # Two skin colors on purpose: the one that must stay is the drawing's, and the shades go by what the shrink left of it.
    # They differ on some trainers, and one for both changes sprites without making them better.
    drawn_skin = face_skin(drawn) if early and skin is None else skin
    rgba = few_enough(rgba)
    skin = face_skin(rgba) if skin is None else skin
    face = faces[kept] if faces is not None else face_weight(rgba[..., 3] > 0) > 1 if kind == "trainer" else None
    drawn_face = faces if faces is not None else face_weight(drawn[..., 3] > 0) > 1 if early else None

    def settled(cells):
        return settle_skin(cells, kind, skin, settings["beige"]) if settings["skin"] and skin is not None else cells

    def shaded(cells):
        return settled(ladder(cells, kind, skin, face, settings["beige"]) if settings["ladder"] else cells)

    def lined(cells):
        return outline(cells, kind, settings["darker"], settings["outline"], settings["lit"]) if settings["outline"] or settings["lit"] else cells

    def lit(cells):
        return keep_lit(cells, kind, settings["darker"]) if settings["lit"] else cells

    if not early:
        rgba = shaded(rgba)
    if not settings["limit"]:
        return lit(settled(lined(rgba)))
    # The outline brings colors of its own. A few of the figure's make room, and then the closest of all go,
    # which are mostly shades of the outline: making room for every one of those costs the hair its color.
    for colors in range(settings["colors"], max(0, settings["colors"] - ROOM), -1):
        if early:  # by the pixels of the whole drawing, or the lines that go could tip the choice between two close shades
            done = fewest_colors(drawn, colors, drawn_face, drawn_skin, settings["greys"], together)[kept]
            done = lined(shaded(merged(done)))
        else:  # dropping colors moves pixels to shades beside them, so the skin is settled once more
            done = settled(lined(settled(fewest_colors(rgba, colors, face, greys=settings["greys"], together=together))))
        if len(np.unique(done[done[..., 3] > 0], axis=0)) <= settings["colors"]:
            break
    return lit(fewest_colors(done, settings["colors"], face, greys=settings["greys"], together=together))


def few_enough(rgba, colors=MANY, at=None):
    """At most this many colors, when there are more than that or than at."""
    opaque = rgba[..., 3] > 0
    if len(np.unique(rgba[opaque][:, :3], axis=0)) <= (at or colors):
        return rgba
    out = rgba.copy()
    read = Image.fromarray(rgba[opaque][None, :, :3]).quantize(colors, method=Image.Quantize.MEDIANCUT, kmeans=2, dither=Image.Dither.NONE)
    out[opaque, :3] = np.asarray(read.convert("RGB"))[0]
    return out


def right_height(rgba, canvas):
    fewest, most = canvas.limits
    return fewest <= len(rgba) <= most


def fewest_colors(rgba, colors=15, face=None, skin=None, greys=False, together=False):
    """At most this many colors, each channel on the console's 5-bit steps, alpha on or off.

    Drops one of the two closest colors until few enough are left. Nothing is averaged, so what stays
    is still on its ladder. A color weighs the fourth root of its pixel count, so a few eye whites
    outlast one of many near-equal shades of cloth. The color closest to skin, or to each of several skins, always stays.
    With greys, a color with hardly a tint gets one step for all three channels, so black cloth turns neither navy nor brown.
    With together, the colors that stay are chosen as a set (closest_set) and not by dropping one after the other.
    """
    opaque = rgba[..., 3] > 0
    palette, index, counts = np.unique(rgba[opaque][:, :3], axis=0, return_inverse=True, return_counts=True)
    if face is not None:  # glasses and eyes are few pixels, but they are what a face is known by
        counts = counts + FACE_COLORS * np.bincount(index.reshape(-1), face[opaque], len(palette))
    palette, target = palette.astype(float), np.arange(len(palette))
    stays = [] if skin is None else sorted({int(np.linalg.norm(palette - one, axis=1).argmin()) for one in np.atleast_2d(skin)})
    if len(palette) > colors:
        target = (closest_set if together else merged_pairs)(palette, counts, colors, stays)
    five = np.round(palette * 31 / 255).astype(int)
    if greys:
        dull = np.ptp(palette, axis=1) <= np.clip(NEAR_GREY * palette.max(axis=1), *DULL)
        five[dull] = np.round(palette[dull].mean(axis=1, keepdims=True) * 31 / 255).astype(int)
    out = np.zeros_like(rgba)
    out[opaque, :3] = (five * 255 // 31)[target[index.reshape(-1)]]
    out[opaque, 3] = 255
    return out


def merged_pairs(palette, counts, colors, stays=()):
    """For each color the one it becomes, when one of the two closest goes until this many are left."""
    weight, target = counts ** 0.25, np.arange(len(palette))
    weight[list(stays)] = 1e9
    alive = list(range(len(palette)))
    # A red lens is close to brown skin in color, but it is another thing.
    other = np.array([[1 if same_material(a, b) else 3 for a in palette] for b in palette])
    while len(alive) > colors:
        p, w = palette[alive], weight[alive]
        cost = ((p[:, None] - p[None]) ** 2).sum(axis=2) * (w[:, None] * w / (w[:, None] + w))
        cost *= other[np.ix_(alive, alive)]
        np.fill_diagonal(cost, np.inf)
        keep, gone = sorted((alive[i] for i in np.unravel_index(cost.argmin(), cost.shape)), key=lambda i: -weight[i])
        weight[keep] += weight[gone]
        target[target == gone] = keep
        alive.remove(gone)
    return target


def closest_set(palette, counts, colors, stays=()):
    """For each color the one it becomes, among the colors that as a set leave the figure closest to its own.

    A small thing in a color of its own keeps it, where dropping one color after the other never takes an early step back.
    """
    spots = lab(palette) * (LIGHTNESS, 1, 1)
    # What it costs to draw each color (row) in each other (column).
    cost = np.linalg.norm(spots[:, None] - spots[None], axis=2) ** 1.5 * (counts ** 0.6)[:, None]
    chosen = list(stays)
    while len(chosen) < colors:  # first, one at a time, the color that helps most
        total = np.minimum(cost[:, chosen].min(axis=1, initial=np.inf)[:, None], cost).sum(axis=0)
        total[chosen] = np.inf
        chosen.append(int(total.argmin()))
    least = cost[:, chosen].min(axis=1).sum()
    while True:  # then the best swap of a chosen color for another, until none helps
        swaps = []
        for i in range(len(chosen)):
            if chosen[i] not in stays:
                total = np.minimum(cost[:, chosen[:i] + chosen[i + 1:]].min(axis=1, initial=np.inf)[:, None], cost).sum(axis=0)
                swaps.append((total.min(), i, int(total.argmin())))
        best, i, other = min(swaps, default=(np.inf, 0, 0))
        if best >= least - 1e-6:
            return np.array(chosen)[cost[:, chosen].argmin(axis=1)]
        least, chosen[i] = best, other


def lab(colors):
    """RGB colors in CIE Lab, where a distance is about how different two colors look."""
    light = colors / 255
    light = np.where(light > 0.04045, ((light + 0.055) / 1.055) ** 2.4, light / 12.92)
    xyz = light @ np.array([[0.4124, 0.2126, 0.0193], [0.3576, 0.7152, 0.1192], [0.1805, 0.0722, 0.9505]]) / (0.9505, 1, 1.089)
    x, y, z = np.moveaxis(np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116), -1, 0)
    return np.stack([116 * y - 16, 500 * (x - y), 200 * (y - z)], axis=-1)


def place(rgba, width, height, feet_row, middle=None):
    """On the canvas with the feet on their row and the middle, or else the figure, centred."""
    h, w = rgba.shape[:2]
    canvas = np.zeros((height, width, 4), np.uint8)
    y, x = feet_row + 1 - h, (width - w) // 2 if middle is None else width // 2 - middle
    canvas[y:y + h, x:x + w] = rgba
    return canvas


def save_indexed(rgba, file):
    """4-bit indexed PNG with the transparent color in slot 0."""
    opaque = rgba[..., 3] > 0
    palette, index = np.unique(rgba[opaque][:, :3], axis=0, return_inverse=True)
    assert len(palette) <= 15
    img = np.zeros(rgba.shape[:2], np.uint8)
    img[opaque] = index.reshape(-1) + 1
    im = Image.fromarray(img, "P")
    im.putpalette([0, 0, 0, *palette.flatten().tolist()])
    im.save(file, "PNG", transparency=0, bits=4)


def merge_near(rgba, distance):
    """From the most common color down, each stays or becomes the closest one kept within this distance of it."""
    opaque = rgba[..., 3] > 0
    palette, index, counts = np.unique(rgba[opaque][:, :3], axis=0, return_inverse=True, return_counts=True)
    kept, target = [], np.zeros(len(palette), int)
    for i in np.argsort(-counts, kind="stable"):
        apart = np.linalg.norm(palette[kept].astype(float) - palette[i], axis=1) if kept else np.array([np.inf])
        if apart.min() > distance:
            kept.append(i)
            target[i] = i
        else:
            target[i] = kept[int(apart.argmin())]
    out = rgba.copy()
    out[opaque, :3] = palette[target[index.reshape(-1)]]
    return out


def clean(path, kind, out, settings=None):
    """One raw picture to a sprite in out, and what was found. Without settings, the standard cleanup."""
    with Image.open(path) as image:
        data, found = cleaned(image, kind, settings)
    (out / f"{path.stem}.png").write_bytes(data)
    return path.stem, found


def opaque(image):
    """In RGB. Clear parts become the background we ask models for, so key_background finds them."""
    if not image.has_transparency_data:
        return image.convert("RGB")
    under = Image.new("RGBA", image.size, (255, 0, 255, 255))
    return Image.alpha_composite(under, image.convert("RGBA")).convert("RGB")


def cleaned(image, kind, settings=None):
    """The sprite of an open picture as the bytes of a PNG, and what was found. It writes no file."""
    settings, canvas = usable(settings or preset("standard", kind), kind), CANVASES[kind]
    rgb = np.asarray(opaque(image))
    mask, key, flat, others = key_background(rgb)
    if not settings["background"]:
        mask = np.ones(mask.shape, bool)
    if not mask.any():
        raise NoFigure("no figure in the picture")
    if settings["mirror"]:
        (fig, middle), skin, found = overworld(rgb, mask, settings)
        kept = ...
    else:
        fig, kept, found = trainer_drawn(rgb, mask, settings, kind)
        middle, skin = None, None
    fig = style(fig, kind, skin, settings, kept)
    tall, wide = fig.shape[:2]
    fits = tall <= canvas.height and wide <= canvas.width
    if middle is not None and not 0 <= canvas.width // 2 - middle <= canvas.width - wide:
        middle = None  # off the canvas about its own middle, so the figure is centred
    # The feet go on their row, or lower when a figure needs the last rows of the canvas.
    sprite = place(fig, canvas.width, canvas.height, max(canvas.feet, tall - 1), middle) if fits else fig
    file, colors = io.BytesIO(), len(np.unique(fig[fig[..., 3] > 0], axis=0))
    if settings["limit"] and colors <= 15:  # 4 bits have room for 15 and the transparent one
        save_indexed(sprite, file)
    else:
        Image.fromarray(sprite).save(file, "PNG")
    rows, cols = (np.where(mask.any(axis=axis))[0] for axis in (1, 0))
    return file.getvalue(), {
        "raw_colors": len(np.unique(rgb.astype(np.uint32) @ np.array([1 << 16, 1 << 8, 1], np.uint32))),
        "key": "#%02X%02X%02X" % tuple(int(v) for v in key),
        "flat_border": round(flat, 3), "extra_regions": others,
        "raw_box": [int(v) for v in (cols[0], rows[0], cols[-1] + 1, rows[-1] + 1)],
        "raw_height": round(float(rows[-1] - rows[0] + 1) / len(rgb), 4),  # share of the picture
        "edges": touched(mask) if settings["background"] else [],  # with the background left on, it reaches all of them
        "figure": [wide, tall], "fits": fits, "right_height": right_height(fig, canvas),
        **found, "right_ratio": abs(found["ratio_error"]) <= MAX_RATIO_ERROR, "colors": colors,
    }


def off(settings, found):
    """Whether this sprite isn't as its steps should have made it. The height goes by their own limits, which Full has too."""
    return (not found["fits"] or settings["resize"] and not settings["fewest"] <= found["figure"][1] <= max(settings["fewest"], settings["most"])
            or settings["ratio"] and not found["right_ratio"])


SKIN, WHITE, BLACK, HAIR = (235, 180, 140), (250, 250, 250), (20, 20, 25), (90, 55, 35)


def trainer_figure(tall, wide=30):
    """A person of tall by wide cells: eyes, moustache, many close blues, a bag held out on one side, and the mask."""
    cells, solid = np.zeros((tall, wide + 6, 3), np.uint8), np.zeros((tall, wide + 6), bool)
    cells[:, :wide], solid[:, :wide] = HAIR, True
    mid, head = wide // 2, round(0.28 * tall)
    cells[4:head, mid - 8:mid + 8] = SKIN
    for x in (mid - 6, mid + 3):
        cells[head - 13:head - 10, x:x + 3] = WHITE
        cells[head - 13:head - 10, x + 1] = BLACK
    cells[head - 6:head - 4, mid - 3:mid + 3] = BLACK
    for y in range(head, tall):  # a run of close blues that competes for the 15 colors
        cells[y, :wide] = np.array((60, 90, 150)) + y % 3 * 35 + y % 7 * 3
    cells[40:52, wide:] = (220, 60, 50)
    solid[40:52, wide:] = True
    return cells, solid


def overworld_figure(tall, chin, eye_rows=2, mouth=True, bag=False, glasses=False, stripes=False):
    """A mirrored person of 20 columns with a black outline, one color per cell, and its mask."""
    half = np.zeros((tall, 10, 3), np.uint8)  # the right half, centre column first
    solid = np.ones((tall, 10), bool)
    solid[0, 6:] = solid[1, 8:] = solid[chin:, 8:] = solid[-6:, 0] = False
    half[:] = BLACK
    half[1:chin, :8] = HAIR
    eyes = int(0.62 * chin)
    half[eyes - 2:chin, :6] = SKIN
    half[eyes:eyes + eye_rows, 2:4] = BLACK
    if mouth:
        half[chin - 2, 0] = (150, 90, 70)
    half[chin:-6, :7] = (60, 90, 200)
    if stripes:  # a shirt in the color of the skin
        half[chin + 1:-6:4, :7] = half[chin + 2:-6:4, :7] = SKIN
    half[-6:-1, 1:7] = (70, 70, 90)
    if glasses:
        half[eyes - 1:eyes + eye_rows + 1, 1:5] = (220, 40, 40)
        half[eyes:eyes + eye_rows, 1:5] = (190, 120, 110)
        half[eyes:eyes + eye_rows, 2:4] = BLACK
    figure = np.concatenate([half[:, ::-1], half], axis=1)
    solid = np.concatenate([solid[:, ::-1], solid], axis=1)
    if bag:
        figure, solid = np.pad(figure, ((0, 0), (0, 3), (0, 0))), np.pad(solid, ((0, 0), (0, 3)))
        solid[-14:-7, 18:] = True
        figure[-14:-7, 18:] = BLACK
        figure[-13:-8, 18:-1] = WHITE
    return figure, solid


def drifting(cells, size, rng, mirrored=True):
    """The cells drawn as a model draws them: a grid that wanders by 4 pixels, and noise."""
    counts = [np.diff(np.round(np.arange(n + 1) * size + 4 * np.sin(np.arange(n + 1) / 4))).astype(int)
              for n in cells.shape[:2]]
    if mirrored:
        half = counts[1][10:20]  # the drift is mirrored about the centre line, as the drawing is
        counts[1][:20] = np.append(half[::-1], half)
    big = cells.repeat(counts[0], 0).repeat(counts[1], 1)
    return big if big.ndim == 2 else np.clip(big + rng.integers(-5, 6, big.shape), 0, 255).astype(np.uint8)


def trainer_test():
    rng = np.random.default_rng(3)
    canvas = CANVASES["trainer"]
    for tall, size in ((78, 11), (72, 13), (86, 9.5), (100, 9), (60, 14)):
        cells, solid = trainer_figure(tall)
        rgb, mask = drifting(cells, size, rng, False), drifting(solid, size, rng, False)
        small, found = trainer(rgb, mask)
        case = tall, size, found["drawn"], small.shape
        drawn = found["drawn"][1]  # rows of one plain color leave no line to count
        assert abs(drawn / tall - 1) < 0.05, (case, "drawn cells miscounted")
        assert len(small) == np.clip(drawn, 68, 78) == len(found["rows_kept"]), case
        # The standard cleanup and a plain resize keep the drawn height too, or go to the nearest one allowed.
        for way in ({}, {"size": "nearest", "inside": True}):
            kept, resized = trainer(rgb, mask, preset("standard", "trainer") | way)
            assert len(kept) == np.clip(drawn, *canvas.limits) == resized["wanted_rows"], (case, way, kept.shape)
            assert abs(resized["ratio_error"]) <= MAX_RATIO_ERROR and right_height(kept, canvas), (case, way, resized)
        assert abs(found["ratio_error"]) <= MAX_RATIO_ERROR, (case, found)
        done, mid = style(small, "trainer"), round(small.shape[1] * 15 / 36)
        eyes = [ndimage.label(near(side, BLACK, 30) & (ndimage.uniform_filter(near(side, WHITE).astype(float), 3) > 0))[1]
                for side in (done[4:18, mid - 9:mid], done[4:18, mid:mid + 9])]
        assert min(eyes) >= 1, (case, "an eye lost", eyes)
        assert near(done[10:24, mid - 4:mid + 4], BLACK, 30).sum() >= 4, (case, "moustache lost")
        assert len(np.unique(done[done[..., 3] > 0], axis=0)) <= 15, case
        # The bag stays on its side, and nothing is mirrored over.
        red = near(done, (220, 60, 50), 90) & (done[..., 1] < 100)
        assert red[:, mid:].sum() > 20 and not red[:, :mid].any(), (case, "bag lost or mirrored")
    # Too wide for the canvas: only as many rows go as the width needs, and the wanted height is kept to say so.
    cells, solid = (np.repeat(part, 3, axis=1) for part in trainer_figure(72))
    rgb, mask = drifting(cells, 11, rng, False), drifting(solid, 11, rng, False)
    for name, way in (("full", {}), ("standard", {}), ("standard", {"size": "nearest", "inside": True})):
        small, found = trainer(rgb, mask, preset(name, "trainer") | way)
        rows, columns = small.shape[:2]
        assert rows < preset(name, "trainer")["fewest"] <= found["wanted_rows"] and columns <= canvas.width < (rows + 2) * mask.shape[1] / mask.shape[0], (name, small.shape, found)
    # A figure drawn in fewer than half the rows a trainer needs has each row repeated.
    cells, solid = (part[::2] for part in trainer_figure(60))
    small, kept, _ = fit(np.dstack([cells, solid * 255]).astype(np.uint8), canvas.limits[0], 24)
    assert len(small) == canvas.limits[0] and set(kept) == set(range(30)), kept


def bent_test():
    """A face drawn half a block lower than the rest of the figure still comes out whole."""
    cells, solid = trainer_figure(78)
    head, size = round(0.28 * 78), 12
    rgb, mask = (part.repeat(size, 0).repeat(size, 1) for part in (cells, solid))
    middle = np.s_[7 * size:23 * size]
    rgb[5 * size + size // 2:head * size, middle] = rgb[5 * size:head * size - size // 2, middle].copy()
    marks = np.s_[head - 14:head - 3, 8:22]  # the eyes and the moustache, with skin around them
    wrong = {}
    for way in ("grid", "bent"):
        made, _ = trainer(rgb, mask, preset("raw", "trainer") | {"size": way, "shades": True})
        assert made.shape[:2] == cells.shape[:2], (way, made.shape)
        wrong[way] = min((np.abs(np.roll(made, up, 0)[marks][..., :3].astype(int) - cells[marks]).max(axis=2) > 30).sum() for up in (0, -1))
    assert wrong["bent"] == 0 < wrong["grid"], ("cells of the face read wrong", wrong)


def whole_test():
    """A trainer drawn over 80 rows comes down to 80 with each row and column of its face, and nothing mixed."""
    rng = np.random.default_rng(3)
    for tall, size in ((88, 11), (88, 12)):
        cells, solid = trainer_figure(tall)
        rgb, mask = drifting(cells, size, rng, False), drifting(solid, size, rng, False)
        head = round(0.28 * tall)
        face = cells[head - 13:head - 4, 9:21].astype(int)  # eyes, nose and moustache
        found = {}
        for whole in (False, True):
            made, _ = trainer(rgb, mask, preset("standard", "trainer") | {"size": "bent", "whole": whole})
            assert len(made) == 80 and abs(made.shape[1] / 80 / (mask.shape[1] / mask.shape[0]) - 1) <= MAX_RATIO_ERROR, (tall, made.shape)
            views = np.lib.stride_tricks.sliding_window_view(made[..., :3].astype(int), (*face.shape[:2], 3))[:, :, 0]
            found[whole] = (np.abs(views - face).max(axis=(2, 3, 4)) < 30).any()
        assert found == {False: False, True: True}, (tall, "the face as drawn, without and with the step", found)
    # Drawn in far more rows, the face shrinks too, or the head would grow large over a short body.
    cells, solid = trainer_figure(130)
    cells[:36], cells[36:] = SKIN, (60, 90, 150)  # the head is 36 of 130 rows, 22 of 80
    cells[36::2] = (95, 125, 185)
    rgb, mask = (part.repeat(8, 0).repeat(8, 1) for part in (cells, solid))
    made, _ = trainer(rgb, mask, preset("standard", "trainer") | {"size": "bent", "whole": True})
    head = near(made[:, 10], SKIN).sum()
    assert len(made) == 80 and 22 <= head <= 22 * 1.12, ("rows of the head", head)

    # A figure that is in range, or grows, is the same with the step.
    for tall in (72, 78):
        rgb, mask = (part.repeat(10, 0).repeat(10, 1) for part in trainer_figure(tall))
        one, other = (trainer(rgb, mask, preset("standard", "trainer") | {"size": "bent", "whole": whole})[0] for whole in (False, True))
        assert np.array_equal(one, other), (tall, "changed without a row to lose")

    # The box holds the skin of the face. Without skin, or with a speck of it, it is where a trainer's face usually is.
    cells, solid = trainer_figure(90)
    head = round(0.28 * 90)
    cells[:head] = (70, 70, 75)  # brown hair would pass for skin
    grey = np.dstack([cells, solid * np.uint8(255)])
    usual = face_box(grey)
    assert usual[0].start == 10 and 30 <= usual[0].stop <= 34, usual
    speck, small = grey.copy(), grey.copy()
    speck[16:18, 14:16, :3] = SKIN
    small[14:26, 10:21, :3] = SKIN
    assert face_box(speck) == usual, "a speck taken for a face"
    assert face_box(small) == (slice(13, 27), slice(8, 23)), face_box(small)


def light_test():
    """A light sprite is the drawn cells, in their own colors and at their own size."""
    rng = np.random.default_rng(6)
    colors = np.array([(20, 20, 30), (220, 60, 50), (70, 110, 200), (240, 190, 140)])
    with TemporaryDirectory() as folder:
        for tall, saved, feet in ((70, (80, 80), 77), (80, (80, 80), 79), (90, (90, 24), 89)):
            cells = colors[rng.integers(0, 4, (tall, 24))].astype(np.uint8)
            raw = np.full((tall * 11 + 90, 24 * 11 + 90, 3), (255, 0, 255), np.uint8)
            figure = drifting(cells, 11, rng, False)
            raw[40:40 + figure.shape[0], 50:50 + figure.shape[1]] = figure
            path = Path(folder, f"01_model_trainer_{tall}.png")
            Image.fromarray(raw).save(path)
            out = Path(folder, "out")
            out.mkdir(exist_ok=True)
            _, found = clean(path, "trainer", out, preset("light", "trainer"))
            assert json.loads(json.dumps(found)) == found, found
            sprite = np.asarray(Image.open(out / path.name))
            assert found["figure"] == [24, tall] and found["fits"] == (tall <= 80) and found["colors"] == 4, found
            assert sprite.shape[:2] == saved and np.flatnonzero(sprite[..., 3].any(axis=1))[-1] == feet, (tall, sprite.shape)
            assert set(np.unique(sprite[..., 3])) <= {0, 255}
            assert near(crop(sprite), cells.astype(int), 6).all(), (tall, "a cell changed its color")
            assert len(found["rows"]) == tall + 1 and len(found["columns"]) == 25, found

    # A thin mark or a blended rim doesn't tint its block.
    block = np.full((10, 10, 3), SKIN, np.uint8)
    block[4:6] = BLACK
    assert (own_colors(block, np.ones((10, 10), bool), [0, 10], [0, 10])[0, 0, :3] == SKIN).all()

    # On the drawn grid every pixel counts and no color is cut first, however many there are.
    block = np.full((29, 30, 3), SKIN, np.uint8)
    block.reshape(-1, 3)[::3] = BLACK
    assert (own_colors(block, np.ones((29, 30), bool), [0, 29], [0, 30], rim=0)[0, 0, :3] == SKIN).all()
    many = np.full((90, 60, 4), 255, np.uint8)
    many[..., :3] = np.stack(np.unravel_index(np.arange(5400) * 3, (26, 26, 26)), axis=1).reshape(90, 60, 3) * 9
    assert (style(many, "trainer", settings=preset("light", "trainer")) == merge_near(many, 16)).all()

    # Noise around one color becomes that color. Two shades the model drew apart stay apart.
    row = np.full((1, 6, 4), 255, np.uint8)
    row[0, :, :3] = SKIN, SKIN, (230, 184, 138), (214, 160, 120), (214, 160, 120), BLACK
    merged = merge_near(row, 16)[0, :, :3]
    assert (merged[:3] == SKIN).all() and (merged[3:] == row[0, 3:, :3]).all(), merged


def style_test():
    """Shades on the ladder with their hue, the dark neck kept, an outline per type, and 15 colors."""
    def figure(kind):
        cells = np.zeros((78, 30, 4) if kind == "trainer" else (30, 20, 4), np.uint8)
        cells[:] = (*HAIR, 255)
        return cells

    skin = np.array(SKIN, float)
    for kind, steps in SKIN_STEPS.items():
        cells = figure(kind)
        tall, wide = cells.shape[:2]
        head, mid, reach = round(tall * (0.27 if kind == "trainer" else 0.54)), wide // 2, 6
        cells[head // 3:head, mid - reach:mid + reach, :3] = SKIN
        # The in-between shades a model adds, and a dark neck.
        for up, step in enumerate((steps[1] + 0.07, steps[2] - 0.06, steps[2]), 1):
            cells[head - up, mid - reach:mid + reach, :3] = skin * step
        cells[head:, :, :3] = (70, 100, 190)
        lower = head + (20 if kind == "trainer" else 4)  # below where a trainer's face can be
        cells[lower:lower + 4, 2:-2, :3] = (62, 90, 172)  # one blue too many
        done = style(cells, kind, skin)
        face = done[head // 3:head, mid - reach:mid + reach, :3].reshape(-1, 3)
        light = {tuple(color.tolist()): color.mean() / skin.mean() for color in np.unique(face, axis=0)}
        off = {c: round(v, 2) for c, v in light.items() if min(abs(v - step) for step in steps) > 0.05}
        assert not off, (kind, "skin off its steps", off)
        if kind == "overworld":
            assert any(abs(v - steps[-1]) < 0.05 for v in light.values()), "the dark neck shade is gone"
        blues = np.unique(done[head + 2:-2, 3:-3, :3].reshape(-1, 3), axis=0)
        assert len(blues) == 1, (kind, "close shades of one cloth stay apart", blues)

        dark = done[..., :3].max(axis=2) <= 45
        assert dark[:, -1].all() and dark[-1].all(), (kind, "no black on the shaded sides")
        assert not dark[head + 2:-1, 0].any() if kind == "trainer" else dark[head + 2:-1, 0].all(), (kind, "left side")
        assert not (done[0, 1:-1, :3] == INK).all(axis=-1).any(), (kind, "black on top")

    # A shadow redder than the skin keeps its hue on its step.
    cells = figure("trainer")
    skin = np.array((255, 200, 145), float)
    cells[7:21, 9:21, :3] = skin
    cells[18:20, 9:21, :3] = (215, 125, 80)
    cells[21:, :, :3] = (70, 100, 190)
    red, green, _ = style(cells, "trainer", skin)[18, 15, :3].astype(int)
    assert red - green > 80, ("the shadow took the hue of the skin", red, green)

    # The skin step moves an edge 5% darker than the face back to the face's color. It must stay an edge.
    cells = np.full((78, 30, 4), 255, np.uint8)
    cells[..., :3] = HAIR
    cells[10:20, :20, :3] = SKIN
    settings = preset("raw", "trainer") | {"skin": True, "lit": True, "darker": 5}
    edge = style(cells, "trainer", np.array(SKIN, float), settings)[12:18, 0, :3]
    assert (edge != SKIN).any(axis=1).all(), ("a lit edge in the color of the skin beside it", edge)

    # Never more than 15 colors, with the outline's own, whichever way round.
    many = np.random.default_rng(4).integers(50, 256, (78, 30, 4), np.uint8)
    many[..., 3] = 255
    for early, together in ((False, False), (True, False), (False, True), (True, True)):
        done = style(many, "trainer", skin, preset("full", "trainer") | {"early": early, "together": together, "merge": True})
        assert len(np.unique(done.reshape(-1, 4), axis=0)) <= 15, (early, together)

    # The limit runs first on hair and skin of nearly one color. The hair has more pixels, and the skin still stays.
    cells = np.full((78, 30, 4), 255, np.uint8)
    cells[..., :3], cells[8:22, 9:21, :3] = (190, 134, 68), (226, 160, 96)
    cells[30:, ::2, :3], cells[30:, 1::2, :3] = (60, 90, 150), (250, 250, 250)
    for together in (False, True):
        settings = preset("standard", "trainer") | {"together": together, "colors": 3, "outline": False}
        assert near(style(cells, "trainer", None, settings)[14:16, 14:16], (226, 160, 96), 12).all(), (together, "the skin went to the hair")

    # Of two close blues the one with more pixels stays, counted on the drawing, though the shrink takes more of its rows.
    cells = np.full((90, 30, 4), 255, np.uint8)
    cells[..., :3], cells[8:24, 9:21, :3] = HAIR, (226, 160, 96)
    cells[40:66, :, :3], cells[66:, :, :3] = (60, 90, 150), (75, 105, 165)
    kept = np.ix_(np.delete(np.arange(90), np.arange(41, 51)), np.arange(30))
    settings = preset("raw", "trainer") | {"size": "grid", "limit": True, "early": True, "colors": 3}
    for how, blue in ((dict(rgba=cells, kept=kept), (60, 90, 150)), (dict(rgba=cells[kept]), (75, 105, 165))):
        assert near(style(kind="trainer", settings=settings, **how)[[45, 75], 15], blue, 8).all(), "the shrink chose the color"

    # Few pixels of red sandals and light denim below a blue top. Chosen together, all three keep their colors, and so does the skin.
    # Merging pair by pair takes the sandals to the hair and the denim to the blue.
    sandals, denim, blue, skin = (148, 41, 65), (82, 131, 164), (57, 90, 148), (246, 164, 115)
    cells = np.full((78, 30, 4), 255, np.uint8)
    cells[..., :3], cells[8:24, 9:21, :3] = (156, 82, 49), skin
    foot = 78
    for color, rows in ((sandals, 2), (denim, 3), (blue, 3), ((156, 180, 205), 3), ((0, 0, 0), 9), ((57, 57, 57), 3), ((41, 24, 16), 7)):
        cells[foot - rows:foot, :, :3] = color
        foot -= rows
    for together in (False, True):
        settings = preset("raw", "trainer") | {"size": "grid", "limit": True, "colors": 7, "early": True, "together": together}
        done = style(cells, "trainer", None, settings)
        stays = [near(done[(cells[..., :3] == color).all(axis=2)], color, 12).all() for color in (sandals, denim, blue, skin)]
        assert stays == [together, together, True, True], (together, stays)

    # A suit a little bluer than grey goes to a grey step with the switch, and to a navy one without.
    # Cream stays cream, and dark brown hair, whose channels differ little because it is dark, stays brown.
    suit = np.full((78, 30, 4), 255, np.uint8)
    suit[..., :3], suit[:5, :, :3], suit[60:, :, :3] = (27, 27, 29), (48, 34, 33), (255, 245, 225)
    for greys in (False, True):
        done = style(suit, "trainer", None, preset("raw", "trainer") | {"size": "grid", "limit": True, "colors": 16, "greys": greys})
        assert (np.ptp(done[10, 10, :3]) == 0) == greys and np.ptp(done[70, 10, :3]) > 15, (greys, done[10, 10], done[70, 10])
        assert np.ptp(done[2, 10, :3]) > 10, (greys, "brown hair went grey", done[2, 10])

    # A beige top is no shade of the skin it touches, at the shoulders or lower down.
    cells = np.full((78, 30, 4), 255, np.uint8)
    cells[..., :3], cells[8:24, 9:21, :3], cells[24:50, :, :3], cells[50:, :, :3] = HAIR, (249, 186, 137), (236, 204, 167), (60, 90, 150)
    for beige, skin in ((False, True), (True, True), (True, False)):  # the ladder alone gives it a skin shade too
        done = style(cells, "trainer", None, usable(preset("standard", "trainer") | {"beige": beige, "skin": skin}, "trainer"))
        kept = near(done[15, 15], (249, 186, 137), 10) and near(done[[26, 40], 15], (236, 204, 167), 10).all()
        assert kept == beige, (beige, skin, done[[15, 26, 40], 15])  # without the switch, face and top end up in one color

    # Two greys 17 apart are 14 apart on the console's steps. So the merge at 16 joins them only when the limit runs before it.
    greys = np.full((78, 30, 4), 255, np.uint8)
    greys[:, :15, :3], greys[:, 15:, :3] = 100, 110
    for early, left in ((False, 2), (True, 1)):
        settings = preset("raw", "trainer") | {"size": "grid", "merge": True, "distance": 16, "limit": True, "colors": 16, "early": early}
        assert len(np.unique(style(greys, "trainer", None, settings).reshape(-1, 4), axis=0)) == left, (early, "the limit ran at the wrong time")


def face_test():
    """What sets a trainer's face apart, at each step that could lose it."""
    # Rows with eyes stay, though a row of the hair beside the face changes more pixels.
    cells = np.full((90, 40, 4), 255, np.uint8)
    cells[..., :3] = SKIN
    eyes = np.arange(11, 32, 3)
    cells[eyes, 17:23, :3] = BLACK
    cells[eyes + 1, :7, :3] = cells[eyes + 1, 33:, :3] = BLACK
    kept = fit(cells, 78, 40)[1]
    assert np.isin(eyes, kept).all(), ("eye rows lost", np.setdiff1d(eyes, kept))

    # A moustache drawn thinner than a block is still read.
    figure, solid = trainer_figure(78)
    head = round(0.28 * 78)
    figure[head - 6:head - 4, 12:18] = SKIN
    rgb, mask = figure.repeat(12, 0).repeat(12, 1), solid.repeat(12, 0).repeat(12, 1)
    rgb[(head - 5) * 12 + 4:(head - 5) * 12 + 7, 12 * 12:18 * 12] = BLACK
    read = snap_freely(rgb, mask)
    assert near(read[head - 8:head - 2, 11:19], BLACK, 30).sum() >= 5, "a thin moustache lost"

    # Two close shades of a lens are no cloth, so the ladder leaves them alone.
    cells = np.full((78, 30, 4), 255, np.uint8)
    cells[..., :3] = SKIN
    cells[30:, :, :3] = (70, 100, 190)
    lens = (100, 60, 48), (87, 52, 42)
    cells[14:16, 9:14, :3], cells[14:16, 11:12, :3] = lens
    face = face_weight(cells[..., 3] > 0) > 1
    done = ladder(cells, "trainer", np.array(SKIN, float), face)
    assert (done[14, 9, :3] == lens[0]).all() and (done[14, 11, :3] == lens[1]).all(), done[14, 9:12]

    # Glasses of a few pixels outlast shades of cloth when colors go.
    cells[14:16, 11:12, :3] = (60, 30, 25)
    cells[40:, :, :3] = np.array([(20 + 3 * y, 40 + 3 * y, 120 + 3 * y) for y in range(38)])[:, None]
    done = fewest_colors(cells, 8, face)
    assert (done[14, 9] != done[14, 11]).any(), "the shades of a lens merged before those of cloth"

    # A red lens and brown skin merge after shades of one cloth that are further apart.
    four = np.full((1, 4, 4), 255, np.uint8)
    four[0, :, :3] = (150, 82, 50), (125, 25, 30), (60, 90, 150), (100, 141, 219)
    done = fewest_colors(four, 3)[0]
    assert (done[0] != done[1]).any() and (done[2] == done[3]).all(), done


def overworld_test():
    rng = np.random.default_rng(2)
    canvas = CANVASES["overworld"]

    def made(tall, chin, size=14, **parts):
        figure, solid = overworld_figure(tall, chin, **parts)
        sprite, _skin, found = overworld(drifting(figure, size, rng), drifting(solid, size, rng))
        cells, middle = sprite
        return (figure, solid), cells, int(middle), found

    def halves(cells, middle):
        wide = min(middle, cells.shape[1] - middle)
        return cells[:, middle - wide:middle][:, ::-1], cells[:, middle:middle + wide]

    # Drawn finer than the sprite, with a small head: both halves stay mirrored, the pupils stay
    # apart, the chin is found and head and body come out at the reference proportions.
    for tall, chin, size in ((44, 17, 14), (52, 20, 11), (38, 15, 17)):
        for parts in ({}, {"glasses": True}, {"stripes": True}, {"mouth": False}):
            _, cells, middle, found = made(tall, chin, size, **parts)
            left, right = halves(cells, middle)
            apart = np.abs(left.astype(int) - right).max(axis=2)
            assert apart.max() < 40, (tall, size, parts, "the halves differ at", np.argwhere(apart >= 40).tolist())
            assert abs(found["chin"] * tall - chin) <= 1, (tall, parts, found)
            assert canvas.limits[0] <= len(cells) <= canvas.limits[1], cells.shape
            assert found["resized"] and HEADS_HIGH[0] <= len(cells) / found["head"] <= HEADS_HIGH[1], found
            assert abs(found["ratio_error"]) <= MAX_RATIO_ERROR, (tall, parts, found)
            eyes = Eyes(**found["eyes"])
            row, inner = eyes.top, middle + int(eyes.gap)
            assert eyes.height == 2 and right[row:row + 2, inner - middle:inner - middle + eyes.width, :3].max() < DARK, eyes
            beside = right[row, [inner - middle - 1, inner - middle + eyes.width], :3]
            assert beside.max(axis=-1).min() > DARK, "a pupil ran into its surroundings"
            mouth = cells[found["head"] - 2:found["head"], middle, :3].max(axis=1)
            assert mouth.min() < 0.85 * SKIN[0], (tall, parts, "no mouth")
            if parts.get("glasses"):  # the frame, over the eyes and across the nose
                assert near(right[eyes.top - 1, :3], (220, 40, 40)).all(), "no frame"

    # The height changes as little as it can, and no other step moves it.
    for tall, chin, most, off in ((37, 21, 32, {}), (37, 21, 31, {"heads": False}), (44, 17, 32, {"ratio": False}), (28, 15, 32, {}), (24, 13, 31, {})):
        figure, solid = (drifting(part, 16, rng) for part in overworld_figure(tall, chin))
        (cells, _), _skin, found = overworld(figure, solid, preset("full", "overworld") | {"most": most} | off)
        assert len(cells) == np.clip(found["drawn"][1], 26, most) == found["wanted_rows"], (tall, most, off, cells.shape, found)

    # Wider than the canvas at its own height: it loses only the rows the width needs.
    figure, solid = (drifting(np.repeat(part, 2, axis=1), 16, rng) for part in overworld_figure(29, 16))
    (cells, _), _skin, found = overworld(figure, solid)
    assert found["wanted_rows"] == 29 and cells.shape[1] == canvas.width, (cells.shape, found)
    assert len(cells) < 29 and (len(cells) + 2) * solid.shape[1] / solid.shape[0] > canvas.width, (cells.shape, solid.shape)

    # A bag on one side stays, and the centre line stays with the body.
    _, cells, middle, found = made(44, 17, bag=True)
    left, right = cells[:, :middle], cells[:, middle:]
    assert found["chin"], "no face found beside a bag"
    assert near(right, WHITE).sum() >= CARRIED and not near(left, WHITE).any(), "bag lost or mirrored"
    assert right.shape[1] > left.shape[1] or not cells[:, 0, 3].any()

    # With a bag the columns can miss the proportions by a pair, and then the next pair is tried.
    own = np.random.default_rng(2)
    figure, solid = (drifting(part, 16, own) for part in overworld_figure(36, 19, bag=True))
    wider = (np.arange(int(figure.shape[1] * 1.06)) / 1.06).astype(int)
    _, _skin, found = overworld(figure[:, wider], solid[:, wider])
    assert abs(found["ratio_error"]) <= MAX_RATIO_ERROR, found

    # A small head on a small figure grows. Its pupils still get no more rows than were drawn.
    for eye_rows in (1, 2):
        _, cells, middle, found = made(30, 12, 16, eye_rows=eye_rows)
        assert found["resized"] and found["head"] > 12 and found["eyes"]["height"] <= eye_rows, found

    # The head of a figure at the end of the range keeps its rows, as the log says.
    for tall, chin in ((30, 14), (28, 18)):
        _, cells, middle, found = made(tall, chin, 16)
        assert not found["resized"] and found["head"] == chin and len(cells) == tall, found

    # In range already: every drawn cell stays one cell, and one-row eyes stay one row.
    for eye_rows in (1, 2):
        (figure, solid), cells, middle, found = made(29, 16, 20, eye_rows=eye_rows)
        assert not found["resized"] and cells.shape[:2] == solid.shape, found
        assert ((cells[..., 3] > 0) == solid).all(), "the outline moved"
        assert found["eyes"]["height"] == eye_rows, found
        body = ndimage.binary_erosion(solid)  # the edge gets its outline
        body[:17] = False
        assert near(cells, figure.astype(int), 12)[body].all(), "the body was resampled"

    # Without a face there is nothing to repair, and the figure is still made small in mirrored pairs.
    figure, solid = overworld_figure(44, 17)
    figure[:17][(figure[:17] == SKIN).all(axis=2) | (figure[:17] == (150, 90, 70)).all(axis=2)] = HAIR
    figure[8:13, 4:16] = HAIR
    (cells, middle), _skin, found = overworld(drifting(figure, 14, rng), drifting(solid, 14, rng))
    assert found["chin"] is None and not found["resized"] and len(cells) == np.clip(found["drawn"][1], 26, 31), found
    left, right = halves(cells, int(middle))
    assert (left[..., 3] == right[..., 3]).all()


def near(px, color, by=40):
    return (np.abs(px[..., :3].astype(int) - color).max(axis=-1) < by) & (px[..., 3] > 0)


def self_test():
    refuses_repo(p, "--out")
    rng = np.random.default_rng(1)

    def raw(figure, background):
        h, w = figure.shape[:2]
        big = np.full((h + 90, w + 90, 3), background, np.uint8)
        big[40:40 + h, 50:50 + w] = figure
        return np.clip(big.astype(int) + rng.integers(-6, 7, big.shape), 0, 255).astype(np.uint8)

    # A patch in the background's own color stays on the figure, unless it is the key that was asked for.
    for background, inside in (((255, 0, 255), False), ((225, 90, 30), True)):
        figure = np.full((900, 330, 3), HAIR, np.uint8)
        figure[700:750, 60:110] = background
        mask = key_background(raw(figure, background))[0]
        assert mask[770, 135] == inside and mask[300, 200] and not mask[10, 10], background
    # Where the key blends into the outline, its tint goes.
    ringed = np.full((916, 316, 3), (110, 10, 110), np.uint8)
    ringed[2:-2, 2:-2] = BLACK
    assert key_background(raw(ringed, (255, 0, 255)))[0].sum() == 912 * 312, "tinted edge kept"
    # A held thing of the key's tint stays whole, also where its outline has a gap, and in each of its shades. The key goes
    # from between arm and body, and so do a dull bit of it in a small gap and one darkened by the outline in a larger one.
    for background, shades, dull, dark in (((255, 0, 255), ((185, 90, 190), (110, 40, 130), (75, 30, 95)), (200, 75, 160), (120, 12, 110)),
                                           ((0, 255, 0), ((90, 190, 95), (60, 120, 65), (35, 75, 45)), (75, 200, 90), (12, 120, 14)),
                                           ((60, 200, 80), ((120, 180, 125), (90, 140, 95), (35, 75, 45)), (90, 200, 105), (42, 140, 56))):  # as models miss it
        figure = np.full((900, 330, 3), HAIR, np.uint8)
        figure[100:250, 20:170] = BLACK
        for n, shade in enumerate(shades):
            figure[110 + 44 * n:154 + 44 * n, 30:160] = shade
        figure[120:122, :30] = shades[0]
        figure[400:600, 100:140], figure[400:420, 200:210], figure[500:540, 200:230] = background, dull, dark
        mask = key_background(raw(figure, background))[0][40:940, 50:380]
        assert mask[100:250, 30:170].all(), (background, "a hole in a held thing")
        assert not mask[400:600, 100:140].any() and not mask[402:418, 202:208].any() and not mask[502:538, 202:228].any(), (background, "the key stayed in a gap")

    # A few eye whites outlast many shades of blue cloth.
    cloth = np.full((60, 30, 4), 255, np.uint8)
    cloth[..., :3] = np.array([(45 + y % 20 * 9, 65 + y % 20 * 9, 178 + y % 20 * 3) for y in range(60)])[:, None]
    cloth[5, 10:13, :3] = WHITE
    assert near(fewest_colors(cloth)[5, 10:13], WHITE, 12).all(), "whites merged into cloth"

    # Of black, a little grey and white, grey is the best single color. For two, black and white are, so the grey goes again.
    three = np.full((60, 30, 4), 255, np.uint8)
    three[:28, :, :3], three[28:32, :, :3] = 0, 120
    assert (fewest_colors(three, 2, together=True)[[5, 55], 5, :3] == [[0] * 3, [255] * 3]).all(), "a color chosen early stayed"

    # canvas, rows and columns of the figure, height passes
    for canvas, size, passes in ((CANVASES["trainer"], (78, 40), True), (CANVASES["trainer"], (75, 40), False),
                                 (CANVASES["overworld"], (29, 18), True), (CANVASES["overworld"], (23, 30), False)):
        fig = np.full((*size, 4), 255, np.uint8)
        assert right_height(fig, canvas) == passes, size
        placed = place(fig, canvas.width, canvas.height, canvas.feet)
        assert placed.shape == (canvas.height, canvas.width, 4)
        assert placed[canvas.feet, :, 3].any() and not placed[canvas.feet + 1:, :, 3].any()
        assert set(np.unique(placed[..., 3])) == {0, 255}
    assert [right_height(np.empty((tall, 40)), CANVASES["trainer"]) for tall in (75, 76, 80, 81)] == [False, True, True, False]
    assert [right_height(np.empty((tall, 18)), CANVASES["overworld"]) for tall in (25, 26, 32)] == [False, True, True]
    trainer_test()
    bent_test()
    whole_test()
    light_test()
    style_test()
    face_test()
    overworld_test()

    # A picture of each kind goes all the way, and what is found out about it can be written down.
    figure, solid = overworld_figure(44, 17)
    figure[~solid] = (255, 0, 255)
    with TemporaryDirectory() as folder:
        out = Path(folder, "out")
        out.mkdir()
        for kind, canvas in CANVASES.items():
            path = Path(folder, f"01_model_{kind}_1.png")
            Image.fromarray(raw(figure.repeat(14, 0).repeat(14, 1), (255, 0, 255))).save(path)
            stem, checks = clean(path, kind, out)
            assert json.loads(json.dumps(checks))["right_ratio"] and stem == path.stem, checks
            with Image.open(out / path.name) as sprite:
                assert sprite.size == (canvas.width, canvas.height)
        # One whose shoes the bottom of the picture cuts off is flagged there, and a whole one 1 pixel away from it is not.
        figure, solid = trainer_figure(78)
        figure[~solid] = (255, 0, 255)
        path, whole = Path(folder, "03_model_trainer_1.png"), raw(figure.repeat(12, 0).repeat(12, 1), (255, 0, 255))
        feet = 40 + 78 * 12  # the first row below them
        for turn, edge in enumerate(("bottom", "right", "top", "left")):
            for rows, edges in ((feet - 30, [edge]), (feet, [edge]), (feet + 1, [])):
                Image.fromarray(np.rot90(whole[:rows], turn)).save(path)
                assert clean(path, "trainer", out)[1]["edges"] == edges, (edge, rows)
        assert clean(path, "trainer", out, preset("raw", "trainer"))[1]["edges"] == [], "no background taken out"
        # Full keeps 72 drawn rows, too few for the standard cleanup, and that is no fault of its own.
        figure, solid = trainer_figure(72)
        figure[~solid] = (255, 0, 255)
        path = Path(folder, "02_model_trainer_1.png")
        Image.fromarray(raw(figure.repeat(13, 0).repeat(13, 1), (255, 0, 255))).save(path)
        full, standard = (preset(name, "trainer") for name in ("full", "standard"))
        checks = clean(path, "trainer", out, full)[1]
        assert checks["figure"][1] < 76 and not off(full, checks) and off(standard, checks), checks["figure"]
        # Fewest wins over a lower most, here as in the resize.
        assert not off(full | {"fewest": 80}, clean(path, "trainer", out, full | {"fewest": 80})[1])
        assert off(full, checks | {"figure": [30, 67]}) and off(full, checks | {"right_ratio": False}) and off(full, checks | {"fits": False})
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--raw", type=Path)
    p.add_argument("--out", type=outside_repo)
    p.add_argument("--models", type=lambda v: v.split(","), help="only these, comma separated")
    start = p.add_mutually_exclusive_group()
    for name in ("full", "light"):
        start.add_argument(f"--{name}", dest="start", action="store_const", const=name, default="standard", help=f"start from the {name} steps, not the standard ones")
    p.add_argument("--inside", action=argparse.BooleanOptionalAction, help="for --size: the largest that fits the canvas, not --rows")
    for step in STEPS:
        if "options" in step:
            p.add_argument(f"--{step['name']}", choices=[option["name"] for option in step["options"]], help=step["about"])
        else:
            p.add_argument(f"--{step['name']}", action=argparse.BooleanOptionalAction, help=step["about"].replace("%", "%%"))
        for number in step.get("numbers", ()):
            p.add_argument(f"--{number['name']}", type=int, help=f"for --{step['name']}")
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    else:
        files = sorted(args.raw.glob("*.png"))
        found = {f.stem.split("_")[1] for f in files}
        models = set(args.models or found)
        if not files or models - found:
            p.error(f"no pictures in {args.raw} for: {', '.join(sorted(models - found)) or 'any model'}")
        files = [f for f in files if f.stem.split("_")[1] in models]
        kinds = [f.stem.split("_")[-2] for f in files]
        chosen = {name: value for name, value in vars(args).items() if value is not None and name in preset("raw", "trainer")}
        settings = {kind: usable(preset(args.start, kind) | chosen, kind) for kind in CANVASES}
        args.out.mkdir(parents=True, exist_ok=True)
        with ProcessPoolExecutor() as pool:
            results = dict(pool.map(clean, files, kinds, [args.out] * len(files), [settings[kind] for kind in kinds]))
        (args.out / "checks.json").write_text(json.dumps(results, indent=1))
        for stem, c in results.items():
            print(stem, c["key"], c["figure"], f"{c['ratio_error']:+.1%}", c["extra_regions"],
                  *(["reaches the edge:", *c["edges"]] if c["edges"] else []),
                  *(["no face found" if not c["chin"] else "head and body resized" if c["resized"]
                     else "in range, not resized"] if "chin" in c else []))
        wrong = [f"{stem}: {c['figure'][0]}x{c['figure'][1]}, proportions {c['ratio_error']:+.1%}"
                 for kind, (stem, c) in zip(kinds, results.items()) if off(settings[kind], c)]
        if wrong:
            raise SystemExit("\n".join(["Larger than the canvas, or height or proportions outside the limits:", *wrong]))
