# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy"]
# ///
"""Turn raw model images into true low-resolution sprites.

  uv run clean.py --raw DIR --out DIR [--models a,b]
      writes DIR/*.png and DIR/checks.json, exits 1 if a figure's height or proportions are off
  uv run clean.py --self-test
      checks the steps on synthetic figures

Order matters: key, make the figure small, repair the face, then cut colors. Nothing interpolates,
because every blended pixel would become a color of its own.

A trainer gets one uniform grid laid over the figure and a shade per cell. An overworld figure is
read on the grid the model drew it on, then loses whole rows and mirrored pairs of columns, with
the head and the body at the reference sprites' proportions. snap.py and face.py hold those steps.
"""
import argparse, json, math
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import NamedTuple

import numpy as np
from PIL import Image
from scipy import ndimage

from face import CARRIED, find_chin, look, outline, repair
from snap import DARK, Eyes, reduce, resize, snap

MAX_RATIO_ERROR = 0.05  # how far width / height may move from the raw figure
SHADES = 64  # shades the raw figure is read in before cells vote
ALIKE = 28  # RGB distance at which two shades mostly stop counting as the same
RARITY = 0.5  # 0 is a plain majority vote; higher keeps more small marks, and more noise
TINT = 45  # how much magenta or green marks a pixel as background; nothing on the figure has it
STARTS = (0, 0.25, 0.5, 0.75)  # how far into its first cell the figure may start
EDGE = 2  # pixels next to the background, blended with its color


class Canvas(NamedTuple):
    width: int
    height: int
    feet: int  # lowest figure row
    fit: tuple[int, int]  # most columns and rows a figure may fill
    limits: tuple[int, int]  # fewest and most rows that pass


HEADS_HIGH = (1.6, 2.1)  # overworld figures drawn in this range keep their proportions
HEAD_SHARE = 16 / 29  # head rows of all rows on the reference overworld sprites

CANVASES = {
    "trainer": Canvas(80, 80, 77, (78, 76), (68, 79)),
    "overworld": Canvas(32, 32, 30, (30, 29), (26, 31)),
}


def key_background(rgb):
    """True where the figure is. The key is read from the border: models miss the exact hex."""
    border = np.concatenate([rgb[:8].reshape(-1, 3), rgb[-8:].reshape(-1, 3),
                             rgb[:, :8].reshape(-1, 3), rgb[:, -8:].reshape(-1, 3)])
    key = np.median(border, axis=0)
    dist = np.abs(rgb.astype(int) - key).max(axis=2)
    # The magenta or green we asked for is not on the figure, so it goes anywhere, such as
    # between arm and body. Any other background the model chose may also be skin or a shirt,
    # so only what touches the image edge goes.
    r, g, b = key
    asked_for = min(r, b) - g > 90 or g - max(r, b) > 90
    near = dist < (90 if asked_for else 28)
    if asked_for:  # blends of the key and the outline are further off, but keep its tint
        red, green, blue = np.moveaxis(rgb.astype(int), 2, 0)
        near |= (np.minimum(red, blue) - green if g < r else green - np.maximum(red, blue)) > TINT
    if not asked_for:
        labels, _ = ndimage.label(near)
        edge = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
        near = np.isin(labels, edge[edge > 0])
    flat = float((np.abs(border.astype(int) - key).max(axis=1) < 28).mean())
    # Join gaps of a few pixels, then keep the largest piece: specks would move the crop.
    labels, n = ndimage.label(ndimage.binary_dilation(~near, iterations=3))
    if n == 0:
        return ~near, key, flat, 0
    sizes = ndimage.sum(~near, labels, range(1, n + 1))
    keep = labels == 1 + int(np.argmax(sizes))
    others = int((np.sort(sizes)[:-1] > 0.05 * sizes.max()).sum())
    return ~near & keep, key, flat, others


def crop(rgba):
    ys, xs = np.where(rgba[..., 3] > 0)
    return rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def shrink(rgb, mask, fit):
    """The figure on square cells of one size, so it keeps its proportions. One shade per cell.

    The grid may start part of a cell off the figure's corner. Of the positions that keep the
    proportions, the one that lines up best with the picture's small marks is used.
    """
    ys, xs = np.where(mask)
    box = np.s_[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    rgb, mask = rgb[box], mask[box]
    height, width = mask.shape
    size = max(height / fit[1], width / fit[0])

    read = Image.fromarray(rgb[mask][None]).quantize(SHADES, method=Image.Quantize.MEDIANCUT, kmeans=2,
                                                     dither=Image.Dither.NONE)
    palette = np.array(read.getpalette()).reshape(-1, 3)
    shade = np.asarray(read)[0]
    alike = np.exp(-((palette[:, None] - palette[None]) ** 2).sum(axis=2) / ALIKE ** 2)
    inner = ndimage.binary_erosion(np.pad(mask, 1), iterations=EDGE)[1:-1, 1:-1][mask]
    votes = np.where(inner, 1, 0.01)

    grids = [lay_grid(mask, shade, votes, palette, alike, size, y, x) for y in STARTS for x in STARTS]
    grids = [(fig, detail) for fig, detail in grids if fig.shape[0] <= fit[1] and fig.shape[1] <= fit[0]]
    closest = min(abs(ratio_error(fig, mask)) for fig, _ in grids)
    return max((g for g in grids if abs(ratio_error(g[0], mask)) <= max(closest, MAX_RATIO_ERROR / 2)),
               key=lambda g: g[1])[0]


def lay_grid(mask, shade, votes, palette, alike, size, start_y, start_x):
    """One sprite from cells of the given size, and how well its cells line up with small marks."""
    rows, cols = ((np.arange(n) / size + start).astype(int) for n, start in zip(mask.shape, (start_y, start_x)))
    h, w, n = rows[-1] + 1, cols[-1] + 1, len(palette)
    cell = (rows[:, None] * w + cols)[mask]
    votes = np.bincount(cell * n + shade, votes, h * w * n).reshape(h, w, n)

    # An eye covers less of its cell than the skin around it, so a plain majority loses it. Each
    # shade's votes, shared with shades like it, are weighed against how common it is nearby.
    nearby = ndimage.uniform_filter(votes, (5, 5, 1), mode="constant")
    share = (nearby @ alike) / np.maximum(nearby.sum(axis=2, keepdims=True), 1e-9)
    share = np.maximum(share, 0.02)
    votes = (votes @ alike) * (votes > 0)
    best = (votes / share ** RARITY).argmax(axis=2)

    solid = np.bincount(cell, minlength=h * w).reshape(h, w) > 0.5 * size * size
    out = np.zeros((h, w, 4), np.uint8)
    out[solid, :3] = palette[best[solid]]
    out[solid, 3] = 255
    return crop(out), np.take_along_axis(votes / share, best[..., None], 2)[solid].sum()


def in_range(rows, head):
    """Whether a figure of this many rows with a head of this many needs no resize."""
    return HEADS_HIGH[0] <= round(rows / head, 1) <= HEADS_HIGH[1]


def overworld(rgb, mask):
    """The figure cut to the sprite's size, its centre column, and what was found and done.

    A figure drawn at a size and with a head that pass keeps every row. It keeps every column too,
    unless its proportions then miss the limit: a centre column counts as two, one per half.
    """
    ys, xs = np.where(mask)
    box = np.s_[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    drawn, eyes = snap(rgb[box], mask[box])
    chin, canvas = find_chin(drawn, eyes), CANVASES["overworld"]
    face = look(drawn, eyes, chin) if chin else None
    tall, (fewest, most) = len(drawn.cells), canvas.limits
    keeps_head = bool(chin) and in_range(tall, chin)
    figure = crop(drawn.cells).shape[1]
    height, width = mask[box].shape

    def at(rows):
        head = None
        if chin:  # the closest whole row that is in range
            wanted = chin * rows / tall if keeps_head else rows * HEAD_SHARE
            head = min((h for h in range(1, rows) if in_range(rows, h)), key=lambda h: abs(h - wanted))
        scale = head / chin if chin and not keeps_head else rows / tall
        # The body gets the head's width, so hair that hangs past the chin does not break there.
        right = width / height * tall * scale  # columns of the figure in the raw proportions
        per_figure = drawn.cells.shape[1] / figure  # with the empty columns beside a bag
        wide, every = min(right * per_figure, canvas.fit[0]), 2 * math.ceil(drawn.middle)
        as_drawn = keeps_head and rows == tall and every <= canvas.fit[0]
        if as_drawn and abs(every / (right * per_figure) - 1) <= MAX_RATIO_ERROR:
            wide = every
        small = resize(drawn, eyes, chin, head, rows - head, wide) if chin else (reduce(drawn, rows, wide),)
        return crop(small[0].cells).shape[1] / right - 1, head, small

    # A figure drawn at a size that passes keeps its rows. One a row or two over loses only those.
    if fewest <= tall <= most + 2:
        error, head, small = at(min(tall, most))
    else:  # columns go in pairs, so a row more or less can fit the proportions better
        near_fit = (canvas.fit[1], canvas.fit[1] - 1, canvas.fit[1] + 1)
        error, head, small = min(map(at, near_fit), key=lambda made: abs(made[0]))
    return repair(*small, face) if chin else small[0], {
        "drawn": [drawn.cells.shape[1], tall], "chin": chin and round(chin / tall, 4), "head": head,
        "resized": bool(chin) and not keeps_head, "eyes": small[1]._asdict() if chin else None,
        "ratio_error": round(error, 4),
    }


def right_height(rgba, canvas):
    fewest, most = canvas.limits
    return fewest <= len(rgba) <= most


def ratio_error(rgba, mask):
    """How far the sprite's width / height is from the raw figure's, as a share of it."""
    ys, xs = np.where(mask)
    raw = (np.ptp(xs) + 1) / (np.ptp(ys) + 1)
    return float(rgba.shape[1] / rgba.shape[0] / raw - 1)  # json takes no numpy numbers


def reduce_colors(rgba, colors=15):
    """At most 15 colors, each channel on the console's 5-bit steps, alpha on or off.

    Merges the two closest colors until few enough are left. A color weighs the fourth root of its
    pixel count, so a few eye whites outlast one of many near-equal shades of cloth.
    """
    opaque = rgba[..., 3] > 0
    palette, index, counts = np.unique(rgba[opaque][:, :3], axis=0, return_inverse=True, return_counts=True)
    palette, weight, target = palette.astype(float), counts ** 0.25, np.arange(len(palette))
    alive = list(range(len(palette)))
    while len(alive) > colors:
        p, w = palette[alive], weight[alive]
        cost = ((p[:, None] - p[None]) ** 2).sum(axis=2) * (w[:, None] * w / (w[:, None] + w))
        np.fill_diagonal(cost, np.inf)
        keep, gone = (alive[i] for i in np.unravel_index(cost.argmin(), cost.shape))
        total = weight[keep] + weight[gone]
        palette[keep] = (palette[keep] * weight[keep] + palette[gone] * weight[gone]) / total
        weight[keep] = total
        target[target == gone] = keep
        alive.remove(gone)
    five = np.round(palette * 31 / 255).astype(int)
    out = np.zeros_like(rgba)
    out[opaque, :3] = (five * 255 // 31)[target[index.reshape(-1)]]
    out[opaque, 3] = 255
    return out


def place(rgba, width, height, feet_row, middle=None):
    """On the canvas with the feet on their row and the middle, or else the figure, centred."""
    h, w = rgba.shape[:2]
    canvas = np.zeros((height, width, 4), np.uint8)
    y, x = feet_row + 1 - h, (width - w) // 2 if middle is None else width // 2 - middle
    canvas[y:y + h, x:x + w] = rgba
    return canvas


def save_indexed(rgba, path):
    """4-bit indexed PNG with the transparent color in slot 0."""
    opaque = rgba[..., 3] > 0
    palette, index = np.unique(rgba[opaque][:, :3], axis=0, return_inverse=True)
    assert len(palette) <= 15
    img = np.zeros(rgba.shape[:2], np.uint8)
    img[opaque] = index.reshape(-1) + 1
    im = Image.fromarray(img, "P")
    im.putpalette([0, 0, 0, *palette.flatten().tolist()])
    im.save(path, transparency=0, bits=4)
    return len(palette)


def clean(path, kind, out):
    rgb = np.asarray(Image.open(path).convert("RGB"))
    mask, key, flat, others = key_background(rgb)
    canvas = CANVASES[kind]
    if kind == "overworld":
        (fig, middle), found = overworld(rgb, mask)
    else:
        fig, middle = shrink(rgb, mask, canvas.fit), None
        found = {"ratio_error": round(ratio_error(fig, mask), 4)}
    sprite = place(reduce_colors(fig), canvas.width, canvas.height, canvas.feet, middle)
    rows, cols = (np.where(mask.any(axis=axis))[0] for axis in (1, 0))
    return path.stem, {
        "raw_colors": len(np.unique(rgb.reshape(-1, 3), axis=0)),
        "key": "#%02X%02X%02X" % tuple(int(v) for v in key),
        "flat_border": round(flat, 3), "extra_regions": others,
        "raw_box": [int(v) for v in (cols[0], rows[0], cols[-1] + 1, rows[-1] + 1)],
        "raw_height": round(float(rows[-1] - rows[0] + 1) / len(rgb), 4),  # share of the picture
        "touches_edge": bool(mask[0].any() or mask[-1].any() or mask[:, 0].any() or mask[:, -1].any()),
        "figure": [fig.shape[1], fig.shape[0]], "right_height": right_height(fig, canvas),
        **found, "right_ratio": abs(found["ratio_error"]) <= MAX_RATIO_ERROR,
        "colors": save_indexed(sprite, out / f"{path.stem}.png"),
    }


SKIN, WHITE, BLACK, HAIR = (235, 180, 140), (250, 250, 250), (20, 20, 25), (90, 55, 35)


def test_figure(cell, wide=30, tall=80):
    """A person drawn on a grid of its own, finer than the sprite's: eyes, moustache, many blues."""
    grid = np.zeros((tall, wide, 3), np.uint8)
    grid[:] = HAIR
    mid = wide // 2
    grid[6:24, mid - 8:mid + 8] = SKIN
    for x in (mid - 6, mid + 3):
        grid[11:14, x:x + 3] = WHITE
        grid[11:14, x + 1] = BLACK
    grid[18:20, mid - 3:mid + 3] = BLACK
    for y in range(24, tall):  # a run of close blues that competes for the 15 colors
        grid[y, :] = (100 + y % 12 * 9, 140 + y % 9 * 8, 190 + y % 7 * 8)
    rows, cols = (np.arange(int(n * cell)) * n // int(n * cell) for n in (tall, wide))
    return grid[rows][:, cols]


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


def drifting(cells, size, rng):
    """The cells drawn as a model draws them: a grid that wanders by 4 pixels, and noise."""
    counts = [np.diff(np.round(np.arange(n + 1) * size + 4 * np.sin(np.arange(n + 1) / 4))).astype(int)
              for n in cells.shape[:2]]
    half = counts[1][10:20]  # the drift is mirrored about the centre line, as the drawing is
    counts[1][:20] = np.append(half[::-1], half)
    big = cells.repeat(counts[0], 0).repeat(counts[1], 1)
    return big if big.ndim == 2 else np.clip(big + rng.integers(-5, 6, big.shape), 0, 255).astype(np.uint8)


def overworld_test():
    rng = np.random.default_rng(2)
    canvas = CANVASES["overworld"]

    def made(tall, chin, size=14, **parts):
        figure, solid = overworld_figure(tall, chin, **parts)
        sprite, found = overworld(drifting(figure, size, rng), drifting(solid, size, rng))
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

    # A bag on one side stays, and the centre line stays with the body.
    _, cells, middle, found = made(44, 17, bag=True)
    left, right = cells[:, :middle], cells[:, middle:]
    assert found["chin"], "no face found beside a bag"
    assert near(right, WHITE).sum() >= CARRIED and not near(left, WHITE).any(), "bag lost or mirrored"
    assert right.shape[1] > left.shape[1] or not cells[:, 0, 3].any()

    # A small head on a small figure grows. Its pupils still get no more rows than were drawn.
    for eye_rows in (1, 2):
        _, cells, middle, found = made(30, 12, 16, eye_rows=eye_rows)
        assert found["resized"] and found["head"] > 12 and found["eyes"]["height"] <= eye_rows, found

    # The head of a figure at the end of the range keeps its rows, as the log says.
    for tall, chin in ((30, 14), (28, 18)):
        _, cells, middle, found = made(tall, chin, 16)
        assert not found["resized"] and found["head"] == chin and len(cells) == tall, found

    # Light cloth at the edge gets a dark outline, and nothing inside changes.
    cloth = np.full((6, 6, 4), 255, np.uint8)
    lined = outline(cloth, np.array(SKIN, float))
    assert (lined[[0, -1], :, :3] < DARK).all() and (lined[:, [0, -1], :3] < DARK).all(), "a light edge"
    assert (lined[1:-1, 1:-1] == 255).all(), "the outline is wider than one pixel"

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
    (cells, middle), found = overworld(drifting(figure, 14, rng), drifting(solid, 14, rng))
    assert found["chin"] is None and not found["resized"] and len(cells) in (28, 29, 30), found
    left, right = halves(cells, int(middle))
    assert (left[..., 3] == right[..., 3]).all()


def near(px, color, by=40):
    return (np.abs(px[..., :3].astype(int) - color).max(axis=-1) < by) & (px[..., 3] > 0)


def self_test():
    rng = np.random.default_rng(1)
    trainer, small = CANVASES["trainer"], CANVASES["overworld"]

    def raw(figure, background):
        h, w = figure.shape[:2]
        big = np.full((h + 90, w + 90, 3), background, np.uint8)
        big[40:40 + h, 50:50 + w] = figure
        return np.clip(big.astype(int) + rng.integers(-6, 7, big.shape), 0, 255).astype(np.uint8)

    for cell in (8.0, 9.3, 11.7):
        for background in ((255, 0, 255), (225, 90, 30)):
            figure = test_figure(cell)
            if background != (255, 0, 255):  # a patch in the background's own color, like skin on orange
                figure[-200:-150, 60:110] = background
            big = raw(figure, background)
            mask = key_background(big)[0]
            fig = shrink(big, mask, trainer.fit)
            assert fig.shape[0] in (75, 76) and abs(ratio_error(fig, mask)) < 0.03, fig.shape
            assert fig[1:-1, 1:-1, 3].all(), "a hole in the figure"
            done = reduce_colors(fig)
            assert len(np.unique(done[done[..., 3] > 0], axis=0)) <= 15
            half = done.shape[1] // 2
            eyes = [near(side, WHITE) for side in (done[:22, :half], done[:22, half:])]
            assert all(e.sum() >= 3 for e in eyes), "eye whites lost"
            widths = [np.ptp(np.where(e)[1]) + 1 for e in eyes]
            assert abs(widths[0] - widths[1]) <= 1, widths
            assert near(done[15:21, half - 4:half + 4], BLACK).sum() >= 4, "moustache lost"

    # An overworld figure drawn at twice the sprite's detail keeps two separate pupils.
    face = np.full((58, 36, 3), HAIR, np.uint8)
    face[14:30, 6:30] = SKIN
    face[20:24, 11:13] = face[20:24, 23:25] = BLACK
    big = raw(face.repeat(15, 0).repeat(15, 1), (255, 0, 255))
    fig = shrink(big, key_background(big)[0], small.fit)
    assert ndimage.label(near(fig[8:14, 4:14], BLACK))[1] == 2, "a pupil lost"

    # Dark lenses drawn finer than the sprite keep a highlight of one drawn pixel each.
    face = test_figure(1, 40, 104)
    for x in (13, 23):
        face[10:15, x:x + 6] = BLACK
        face[12, x + 2] = WHITE
    big = raw(face.repeat(9, 0).repeat(9, 1), (255, 0, 255))
    done = reduce_colors(shrink(big, key_background(big)[0], trainer.fit))
    assert ndimage.label(near(done[6:13], WHITE, 80))[1] == 2, "a highlight lost"

    # A few eye whites outlast many shades of blue cloth.
    cloth = np.full((60, 30, 4), 255, np.uint8)
    cloth[..., :3] = np.array([(45 + y % 20 * 9, 65 + y % 20 * 9, 178 + y % 20 * 3) for y in range(60)])[:, None]
    cloth[5, 10:13, :3] = WHITE
    assert near(reduce_colors(cloth)[5, 10:13], WHITE, 12).all(), "whites merged into cloth"

    # Where the background blends into the outline, its tint goes. Any other blend hardly votes.
    for background, blend in (((255, 0, 255), (110, 10, 110)), ((225, 90, 30), (120, 55, 28))):
        ringed = np.full((916, 316, 3), blend, np.uint8)
        ringed[EDGE:-EDGE, EDGE:-EDGE] = BLACK
        big = raw(ringed, background)
        mask = key_background(big)[0]
        assert background[2] < 255 or mask.sum() == (916 - 2 * EDGE) * (316 - 2 * EDGE), "tinted edge kept"
        fig = shrink(big, mask, trainer.fit)
        assert near(fig, BLACK, 20)[fig[..., 3] > 0].all(), "background color at the edge"

    # One column of a narrow figure is most of the allowed error, so the grid has to mind the width.
    for width in range(270, 420, 10):
        rgb = rng.integers(0, 256, (29, width // 10, 3), np.uint8).repeat(30, 0).repeat(10, 1)
        mask = np.ones(rgb.shape[:2], bool)
        assert abs(ratio_error(shrink(rgb, mask, small.fit), mask)) <= MAX_RATIO_ERROR, width

    # canvas, raw height and width in pixels, fitted height and width, height passes
    for canvas, drawn, fitted, passes in [
        (trainer, (912, 456), (76, 38), True), (trainer, (500, 250), (76, 38), True),
        (trainer, (800, 900), (69, 78), True), (trainer, (700, 900), (61, 78), False),
        (small, (870, 540), (29, 18), True), (small, (600, 800), (23, 30), False),
    ]:
        rgb = np.full((*drawn, 3), SKIN, np.uint8)
        fig = shrink(rgb, np.ones(drawn, bool), canvas.fit)
        # The grid can start inside a cell, which adds or drops a row.
        assert fig.shape[1] == fitted[1] and abs(fig.shape[0] - fitted[0]) <= 1, (drawn, fig.shape)
        assert right_height(fig, canvas) == passes, drawn
        placed = place(reduce_colors(fig), canvas.width, canvas.height, canvas.feet)
        assert placed.shape == (canvas.height, canvas.width, 4)
        assert placed[canvas.feet, :, 3].any() and not placed[canvas.feet + 1:, :, 3].any()
        assert set(np.unique(placed[..., 3])) == {0, 255}
    overworld_test()

    # A picture of each kind goes all the way, and what is found out about it can be written down.
    figure, solid = overworld_figure(44, 17)
    figure[~solid] = (255, 0, 255)
    with TemporaryDirectory() as folder:
        for kind, canvas in CANVASES.items():
            path = Path(folder, f"01_model_{kind}_1.png")
            Image.fromarray(raw(figure.repeat(14, 0).repeat(14, 1), (255, 0, 255))).save(path)
            stem, checks = clean(path, kind, Path(folder))
            assert json.loads(json.dumps(checks))["right_ratio"] and stem == path.stem, checks
            with Image.open(path) as sprite:
                assert sprite.size == (canvas.width, canvas.height)
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--raw", type=Path)
    p.add_argument("--out", type=Path)
    p.add_argument("--models", type=lambda v: v.split(","), help="only these, comma separated")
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
        args.out.mkdir(parents=True, exist_ok=True)
        kinds = [f.stem.split("_")[-2] for f in files]
        with ProcessPoolExecutor() as pool:
            results = dict(pool.map(clean, files, kinds, [args.out] * len(files)))
        (args.out / "checks.json").write_text(json.dumps(results, indent=1))
        for stem, c in results.items():
            print(stem, c["key"], c["figure"], f"{c['ratio_error']:+.1%}", c["extra_regions"],
                  *("EDGE" for _ in [0] if c["touches_edge"]),
                  *(["no face found" if not c["chin"] else "head and body resized" if c["resized"]
                     else "in range, not resized"] if "chin" in c else []))
        wrong = [f"{stem}: {c['figure'][1]} rows, proportions {c['ratio_error']:+.1%}"
                 for stem, c in results.items() if not (c["right_height"] and c["right_ratio"])]
        if wrong:
            raise SystemExit("\n".join(["Height or proportions outside the limits:", *wrong]))
