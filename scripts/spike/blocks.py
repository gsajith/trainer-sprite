# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy"]
# ///
"""Estimate how many pixels wide the blocks are that a model drew, to fill in "block" in verdicts.csv.

  uv run blocks.py --run DIR --cleaned NAME
      prints, per raw picture, the best sizes for the outline and for the whole figure, each with a
      score up to 1 and the rows the figure would have. Last it lists the pictures to check by eye
  uv run blocks.py --self-test

A size fits when the distances between edges are whole multiples of it, so half the true size fits
too. The size marked "takes" is the largest whose score is at least 80% of the best one. results.py
uses the outline's. It is wrong on a few pictures, and those are nearly always on the list at the end:
half or double the outline's size fits almost as well, or the whole figure says something else. Look
at them in the raw picture and write the size you see in "block". Some pictures mix two sizes, and
some have no regular grid.
"""
import argparse, json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

SIZES = np.arange(4.5, 45, 0.05)
# From 186 pictures measured by eye. Half a size always fits fairly well, up to 0.9 of its score.
# Double fits badly, below 0.1, unless it is the real size.
HALF, DOUBLE, APART = 0.9, 0.4, 1.25


def gaps(edges):
    """Distances between edge positions up to three apart."""
    return [edges[k:] - edges[:-k] for k in (1, 2, 3)]


def fit(d, sizes):
    return np.array([np.cos(2 * np.pi * d / size).mean() for size in sizes])


def best(d, count=3):
    if not len(d):
        return []
    score = fit(d, SIZES)
    peaks = [i for i in range(1, len(SIZES) - 1) if score[i - 1] < score[i] >= score[i + 1]]
    return [(float(SIZES[i]), float(score[i])) for i in sorted(peaks, key=lambda i: -score[i])[:count]]


def largest(sizes):
    top = max(score for _, score in sizes)
    return max(size for size, score in sizes if score >= 0.8 * top)


def joined(found):
    d = np.concatenate(found)
    return d[(d > 2) & (d < 90)]


def outline_gaps(mask):
    """From the steps in the silhouette, seen from all four sides."""
    found = []
    for m in (mask, mask.T):
        for side in (m, m[::-1]):
            edge = np.where(side.any(axis=0), side.argmax(axis=0), -1)
            found += gaps(np.flatnonzero(np.abs(np.diff(edge)) > 2))
    return joined(found)


def figure_gaps(rgb):
    """From color changes along every second row and column."""
    found = []
    for a in (rgb, rgb.transpose(1, 0, 2)):
        # Weighted to the middle, so a sharp edge gives one peak and not three equal ones.
        change = ndimage.convolve1d(np.abs(np.diff(a.astype(int), axis=1)).sum(axis=2).astype(float), [0.25, 0.5, 0.25], axis=1)
        edges = (change == ndimage.maximum_filter1d(change, 5, axis=1)) & (change > 25)
        for line in edges[::2]:
            found += gaps(np.flatnonzero(line))
    return joined(found)


def picture_gaps(run, stem, box):
    """The distances in one raw picture, from the outline and from the whole figure."""
    from clean import key_background
    left, top, right, bottom = box
    rgb = np.asarray(Image.open(run / "raw" / f"{stem}.png").convert("RGB"))
    figure = np.s_[top:bottom, left:right]
    return outline_gaps(key_background(rgb)[0][figure]), figure_gaps(rgb[figure])


def doubts(outline, figure):
    """Why the size the outline takes may be wrong. Empty when nothing speaks against it."""
    if not (sizes := best(outline)):
        return ["the outline has no steps to measure"]
    size, found = largest(sizes), []
    score = fit(outline, size * np.linspace(0.97, 1.03, 13)).max()
    for name, times, share in (("half", 0.5, HALF), ("double", 2, DOUBLE)):
        other = fit(outline, size * times * np.linspace(0.97, 1.03, 13)).max()
        if other >= share * score:
            found.append(f"{name}, {size * times:.1f}, fits almost as well ({other:.2f} against {score:.2f})")
    if (whole := best(figure)) and not 1 / APART < largest(whole) / size < APART:
        found.append(f"the whole figure takes {largest(whole):.1f}")
    return found


def self_test():
    rng = np.random.default_rng(1)
    for size in (7.3, 12.0, 25.6):
        shape = np.zeros((40, 24), bool)  # a figure with an uneven edge
        for y in range(1, 39):
            shape[y, rng.integers(1, 6):24 - rng.integers(1, 6)] = True
        colors = rng.integers(0, 200, (40, 24, 3))
        rows, cols = ((np.arange(int(n * size)) / size).astype(int) for n in shape.shape)
        mask, rgb = shape[rows][:, cols], np.where(shape[..., None], colors, 255)[rows][:, cols]
        for name, found in (("outline", outline_gaps(mask)), ("figure", figure_gaps(rgb))):
            assert abs(largest(best(found)) - size) < 0.2, (name, size, best(found))

    # Edges 1, 2 and 3 blocks apart, give or take a pixel. Half fits less well than the size itself.
    blocks = np.repeat([1, 2, 3], 40)
    clear = 12 * blocks + rng.normal(0, 1, 120)
    assert doubts(clear, clear) == [], doubts(clear, clear)
    # Without the noise half fits just as well.
    assert "half, 6.0, fits" in doubts(12 * blocks, clear)[0]
    # A sixth of the steps lie on half blocks, so 12 is taken although the blocks are 24.
    mixed = np.concatenate([24 * np.repeat([1, 2, 3], 50), np.repeat([12, 36], 15)])
    assert round(largest(best(mixed))) == 12 and any("double, 24" in why for why in doubts(mixed, mixed)), doubts(mixed, mixed)
    assert doubts(clear, clear * 3) == [f"the whole figure takes {largest(best(clear * 3)):.1f}"]
    assert doubts(np.array([]), clear) == ["the outline has no steps to measure"]
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--run", type=Path)
    p.add_argument("--cleaned", default="cleaned")
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    elif not args.run:
        p.error("--run is required")
    else:
        look = {}
        for stem, check in json.loads((args.run / args.cleaned / "checks.json").read_text()).items():
            box = check["raw_box"]
            outline, figure = picture_gaps(args.run, stem, box)
            print(stem)
            for name, distances in (("outline", outline), ("figure", figure)):
                if not (sizes := best(distances)):
                    print(f"  {name:8} has no steps to measure")
                    continue
                listed = ", ".join(f"{size:.1f} ({score:.2f}) {(box[3] - box[1]) / size:.0f} rows" for size, score in sizes)
                print(f"  {name:8} takes {largest(sizes):.1f}: {listed}")
            if why := doubts(outline, figure):
                look[stem] = why
        print(f"\nCheck by eye, {len(look)} pictures:")
        for stem, why in look.items():
            print(f"  {stem}: {'; '.join(why)}")
