# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy"]
# ///
"""Turn raw model images into true low-resolution sprites.

  uv run clean.py --raw DIR --out DIR [--models a,b]
      writes DIR/*.png and DIR/checks.json, exits 1 if a figure's height or proportions are off
  uv run clean.py --self-test
      checks the steps on synthetic figures

Order matters: key, lay one uniform grid over the figure, pick a shade per cell, then cut colors.
Nothing interpolates, because every blended pixel would become a color of its own.
"""
import argparse, json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import NamedTuple

import numpy as np
from PIL import Image
from scipy import ndimage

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


def right_height(rgba, canvas):
    fewest, most = canvas.limits
    return fewest <= len(rgba) <= most


def ratio_error(rgba, mask):
    """How far the sprite's width / height is from the raw figure's, as a share of it."""
    ys, xs = np.where(mask)
    raw = (np.ptp(xs) + 1) / (np.ptp(ys) + 1)
    return rgba.shape[1] / rgba.shape[0] / raw - 1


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


def place(rgba, width, height, feet_row):
    h, w = rgba.shape[:2]
    canvas = np.zeros((height, width, 4), np.uint8)
    y, x = feet_row + 1 - h, (width - w) // 2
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
    fig = shrink(rgb, mask, canvas.fit)
    sprite = place(reduce_colors(fig), canvas.width, canvas.height, canvas.feet)
    rows, cols = (np.where(mask.any(axis=axis))[0] for axis in (1, 0))
    error = ratio_error(fig, mask)
    return path.stem, {
        "raw_colors": len(np.unique(rgb.reshape(-1, 3), axis=0)),
        "key": "#%02X%02X%02X" % tuple(int(v) for v in key),
        "flat_border": round(flat, 3), "extra_regions": others,
        "raw_box": [int(v) for v in (cols[0], rows[0], cols[-1] + 1, rows[-1] + 1)],
        "raw_height": round(float(rows[-1] - rows[0] + 1) / len(rgb), 4),  # share of the picture
        "touches_edge": bool(mask[0].any() or mask[-1].any() or mask[:, 0].any() or mask[:, -1].any()),
        "figure": [fig.shape[1], fig.shape[0]], "right_height": right_height(fig, canvas),
        "ratio_error": round(error, 4), "right_ratio": bool(abs(error) <= MAX_RATIO_ERROR),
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


def near(px, color, by=40):
    return (np.abs(px[..., :3].astype(int) - color).max(axis=-1) < by) & (px[..., 3] > 0)


def self_test():
    rng = np.random.default_rng(1)
    trainer, overworld = CANVASES["trainer"], CANVASES["overworld"]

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
    fig = shrink(big, key_background(big)[0], overworld.fit)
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
        assert abs(ratio_error(shrink(rgb, mask, overworld.fit), mask)) <= MAX_RATIO_ERROR, width

    # canvas, raw height and width in pixels, fitted height and width, height passes
    for canvas, drawn, fitted, passes in [
        (trainer, (912, 456), (76, 38), True), (trainer, (500, 250), (76, 38), True),
        (trainer, (800, 900), (69, 78), True), (trainer, (700, 900), (61, 78), False),
        (overworld, (870, 540), (29, 18), True), (overworld, (600, 800), (23, 30), False),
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
                  *("EDGE" for _ in [0] if c["touches_edge"]))
        wrong = [f"{stem}: {c['figure'][1]} rows, proportions {c['ratio_error']:+.1%}"
                 for stem, c in results.items() if not (c["right_height"] and c["right_ratio"])]
        if wrong:
            raise SystemExit("\n".join(["Height or proportions outside the limits:", *wrong]))
