# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy"]
# ///
"""Turn raw model images into true low-resolution sprites.

  uv run clean.py --raw DIR --out DIR      writes DIR/*.png and DIR/checks.json
  uv run clean.py --self-test              checks the steps on a synthetic sprite

Order matters: key, find the grid, rebuild cells, fit the height, then cut colors. Nothing
interpolates, because every blended pixel would become a color of its own.
"""
import argparse, json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

# canvas width, height, lowest figure row, figure height when it has to be reduced, tallest allowed
CANVASES = {
    "overworld": {"16x32": (16, 32, 30, 20, 22), "64x64": (64, 64, 62, 60, 63)},
    "trainer": {"64x64": (64, 64, 62, 60, 63)},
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


def edge_strength(rgb, mask, axis):
    a = np.where(mask[..., None], rgb, 0).astype(int)
    d = np.abs(np.diff(a, axis=axis)).max(axis=2)
    return d if axis == 0 else d.T


def cell_size(rgb, mask):
    """Cell size in image pixels, fractional, and how clear it is from 0 to 1.

    Models let the grid drift across an image, so one global comb fails. Distances between
    neighboring edges are local: they cluster near 1, 2, 3 cells whatever the drift.
    """
    gaps = []
    for axis in (0, 1):
        d = edge_strength(rgb, mask, axis)
        pad = np.pad(d, ((1, 1), (0, 0)))
        peak = (d > 40) & (d >= pad[:-2]) & (d > pad[2:])
        for line in peak.T[::3]:
            gaps.append(np.diff(np.where(line)[0]))
    gaps = np.concatenate(gaps)
    counts = np.bincount(gaps[(gaps >= 4) & (gaps <= 120)], minlength=121).astype(float)
    dist = np.arange(121)
    sizes = np.arange(5, 40, 0.02)
    scores = []
    for c in sizes:
        w = counts * (dist > 0.6 * c) * (dist < 3.5 * c)  # shorter gaps count as misses below
        scores.append((w * np.cos(2 * np.pi * dist / c)).sum() / counts.sum()
                      - 0.5 * counts[dist <= 0.6 * c].sum() / counts.sum())
    i = int(np.argmax(scores))
    return float(sizes[i]), float(scores[i])


def grid_lines(profile, lo, hi, cell):
    """Cut positions from lo to hi that sit on edges and stay close to one cell apart."""
    n = hi - lo + 1
    strength = np.zeros(n)
    inside = profile[max(lo - 1, 0):hi]
    strength[-len(inside):] = inside
    strength = ndimage.maximum_filter1d(strength, 3) * 0.5 + strength * 0.5
    strength /= np.percentile(strength[strength > 0], 95)
    steps = np.arange(max(2, round(cell * 0.7)), round(cell * 1.3) + 1)
    penalty = 4 * ((steps - cell) / cell) ** 2
    slack = int(cell * 0.4)  # the first and last cells may be cut short by the mask edge
    best = np.full(n, -np.inf)
    back = np.full(n, -1)
    best[:slack + 1] = strength[:slack + 1]
    for i in range(int(steps[0]), n):
        ok = steps <= i
        cand = best[i - steps[ok]] - penalty[ok] - 0.35
        j = int(np.argmax(cand))
        if cand[j] + min(strength[i], 1.0) > best[i]:
            best[i] = cand[j] + min(strength[i], 1.0)
            back[i] = i - steps[ok][j]
    i = n - 1 - slack + int(np.argmax(best[n - 1 - slack:]))
    lines = [i]
    while back[i] >= 0:
        i = int(back[i])
        lines.append(i)
    return lo + np.array(lines[::-1])


def majority(colors, mask, row_edges, col_edges):
    """One pixel per cell: its most common color, or transparent when mostly background."""
    h, w = len(row_edges) - 1, len(col_edges) - 1
    out = np.zeros((h, w, 4), np.uint8)
    for r in range(h):
        for c in range(w):
            box = np.s_[row_edges[r]:row_edges[r + 1], col_edges[c]:col_edges[c + 1]]
            m = mask[box]
            if m.size == 0 or m.mean() <= 0.5:
                continue
            px = colors[box][m]
            # Group near-equal shades, then take the median of the biggest group.
            code = (px >> 4).astype(int) @ [256, 16, 1]
            values, counts = np.unique(code, return_counts=True)
            out[r, c, :3] = np.median(px[code == values[counts.argmax()]], axis=0)
            out[r, c, 3] = 255
    return out


def rebuild(rgb, mask):
    ys, xs = np.where(mask)
    cell, score = cell_size(rgb, mask)
    rows = grid_lines(edge_strength(rgb, mask, 0).clip(0, 80).sum(1), ys.min(), ys.max() + 1, cell)
    cols = grid_lines(edge_strength(rgb, mask, 1).clip(0, 80).sum(1), xs.min(), xs.max() + 1, cell)
    return crop(majority(rgb, mask, rows, cols)), cell, score


def crop(rgba):
    ys, xs = np.where(rgba[..., 3] > 0)
    return rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def drop_lines(rgba, count):
    """Drop the rows that differ least from the row above, spread out over the figure.

    Unlike a majority pass, this keeps marks one cell wide, such as eyes and glasses.
    """
    rows = list(range(len(rgba)))
    px = rgba.astype(int)
    cut = np.zeros(len(rgba))  # how many cuts were made near each row
    for _ in range(count):
        a = px[rows]
        cost = np.abs(a[1:] - a[:-1]).max(axis=2).sum(axis=1) + 60.0
        i = 1 + int(np.argmin(cost * (1 + cut[rows][1:])))
        row = rows.pop(i)
        cut[max(row - 3, 0):row + 4] += 1
    return rgba[rows]


def reduce_to(rgba, height, max_width):
    """Shrink a figure that was drawn on a finer grid than the canvas allows."""
    h, w = rgba.shape[:2]
    scale = min(height / h, max_width / w)
    nh, nw = max(1, round(h * scale)), max(1, round(w * scale))
    if scale > 0.6:
        return crop(drop_lines(drop_lines(rgba, h - nh).swapaxes(0, 1), w - nw).swapaxes(0, 1))
    # Work on an enlarged copy so that cells can cover fractions of a source pixel.
    k = 12
    big = rgba.repeat(k, 0).repeat(k, 1)
    rows = np.round(np.linspace(0, h * k, nh + 1)).astype(int)
    cols = np.round(np.linspace(0, w * k, nw + 1)).astype(int)
    return crop(majority(big[..., :3], big[..., 3] > 0, rows, cols))


def quantise(rgba, colors=15):
    """At most 15 colors, each channel on the console's 5-bit steps, alpha on or off."""
    opaque = rgba[..., 3] > 0
    px = rgba[opaque][:, :3]
    q = Image.fromarray(px[None]).quantize(colors, method=Image.Quantize.MEDIANCUT, kmeans=3,
                                           dither=Image.Dither.NONE).convert("RGB")
    five = (np.asarray(q)[0].astype(int) * 31 + 127) // 255
    out = rgba.copy()
    out[opaque, :3] = five * 255 // 31
    out[~opaque] = 0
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
    small, cell, score = rebuild(rgb, mask)
    checks = {
        "raw_colors": len(np.unique(rgb.reshape(-1, 3), axis=0)),
        "key": "#%02X%02X%02X" % tuple(int(v) for v in key),
        "flat_border": round(flat, 3), "extra_regions": others,
        "cell": round(cell, 2), "grid_score": round(score, 2),
        "native_cells": [small.shape[1], small.shape[0]],
        "touches_edge": bool(mask[0].any() or mask[-1].any() or mask[:, 0].any() or mask[:, -1].any()),
    }
    for name, (w, h, feet, target, tallest) in CANVASES[kind].items():
        fig = small
        if fig.shape[0] > tallest or fig.shape[1] > w:
            fig = reduce_to(small, target, w)
        used = save_indexed(place(quantise(fig), w, h, feet), out / f"{path.stem}_{name}.png")
        checks[name] = {"figure": [fig.shape[1], fig.shape[0]], "colors": used, "reduced": fig is not small}
    return path.stem, checks


def self_test():
    rng = np.random.default_rng(1)
    sprite = np.zeros((40, 24, 3), np.uint8)
    sprite[:] = [255, 0, 255]
    palette = np.array([[40, 40, 90], [200, 60, 40], [240, 200, 150], [30, 120, 60]], np.uint8)
    sprite[4:36, 5:19] = palette[rng.integers(0, 4, (32, 14))]
    cell = 17.3
    yy = np.minimum((np.arange(int(40 * cell)) / cell).astype(int), 39)
    xx = np.minimum((np.arange(int(24 * cell)) / cell).astype(int), 23)
    big = sprite[yy][:, xx].astype(int) + rng.integers(-6, 7, (len(yy), len(xx), 3))
    big = np.clip(big, 0, 255).astype(np.uint8)
    mask, *_ = key_background(big)
    small, found, _ = rebuild(big, mask)
    assert abs(found - cell) < 0.3, found
    assert small.shape[:2] == (32, 14), small.shape
    assert np.abs(small[..., :3].astype(int) - sprite[4:36, 5:19]).max() < 10
    placed = place(quantise(reduce_to(small, 20, 16)), 16, 32, 30)
    assert placed.shape == (32, 16, 4) and placed[30, :, 3].any() and not placed[31, :, 3].any()
    assert set(np.unique(placed[..., 3])) == {0, 255}
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--raw", type=Path)
    p.add_argument("--out", type=Path)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    else:
        args.out.mkdir(parents=True, exist_ok=True)
        files = sorted(args.raw.glob("*.png"))
        kinds = [f.stem.split("_")[-2] for f in files]
        with ProcessPoolExecutor() as pool:
            results = dict(pool.map(clean, files, kinds, [args.out] * len(files)))
        (args.out / "checks.json").write_text(json.dumps(results, indent=1))
        for stem, c in results.items():
            print(stem, c["key"], c["cell"], c["grid_score"], c["native_cells"], c["extra_regions"],
                  *("EDGE" for _ in [0] if c["touches_edge"]))
