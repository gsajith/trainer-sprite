# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy"]
# ///
"""Estimate how many pixels wide the blocks are that a model drew, to fill in "block" in verdicts.csv.

  uv run blocks.py --run DIR --cleaned NAME
      prints, per raw picture, the best sizes for the outline and for the whole figure, each with a
      score up to 1 and the rows the figure would have
  uv run blocks.py --self-test

A size fits when the distances between edges are whole multiples of it, so half the true size fits
too. The size marked "takes" is the largest whose score is at least 80% of the best one. Check it
against the picture: some pictures mix two sizes, and some have no regular grid.
"""
import argparse, json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

SIZES = np.arange(4.5, 45, 0.05)


def gaps(edges):
    """Distances between edge positions up to three apart."""
    return [edges[k:] - edges[:-k] for k in (1, 2, 3)]


def best(distances, count=3):
    d = np.concatenate(distances)
    d = d[(d > 2) & (d < 90)]
    if not len(d):
        return []
    score = np.array([np.cos(2 * np.pi * d / size).mean() for size in SIZES])
    peaks = [i for i in range(1, len(SIZES) - 1) if score[i - 1] < score[i] >= score[i + 1]]
    return [(float(SIZES[i]), float(score[i])) for i in sorted(peaks, key=lambda i: -score[i])[:count]]


def largest(sizes):
    top = max(score for _, score in sizes)
    return max(size for size, score in sizes if score >= 0.8 * top)


def outline_sizes(mask):
    """From the steps in the silhouette, seen from all four sides."""
    found = []
    for m in (mask, mask.T):
        for side in (m, m[::-1]):
            edge = np.where(side.any(axis=0), side.argmax(axis=0), -1)
            found += gaps(np.flatnonzero(np.abs(np.diff(edge)) > 2))
    return best(found)


def figure_sizes(rgb):
    """From color changes along every second row and column."""
    found = []
    for a in (rgb, rgb.transpose(1, 0, 2)):
        # Weighted to the middle, so a sharp edge gives one peak and not three equal ones.
        change = ndimage.convolve1d(np.abs(np.diff(a.astype(int), axis=1)).sum(axis=2).astype(float), [0.25, 0.5, 0.25], axis=1)
        edges = (change == ndimage.maximum_filter1d(change, 5, axis=1)) & (change > 25)
        for line in edges[::2]:
            found += gaps(np.flatnonzero(line))
    return best(found)


def self_test():
    rng = np.random.default_rng(1)
    for size in (7.3, 12.0, 25.6):
        shape = np.zeros((40, 24), bool)  # a figure with an uneven edge
        for y in range(1, 39):
            shape[y, rng.integers(1, 6):24 - rng.integers(1, 6)] = True
        colors = rng.integers(0, 200, (40, 24, 3))
        rows, cols = ((np.arange(int(n * size)) / size).astype(int) for n in shape.shape)
        mask, rgb = shape[rows][:, cols], np.where(shape[..., None], colors, 255)[rows][:, cols]
        for name, found in (("outline", outline_sizes(mask)), ("figure", figure_sizes(rgb))):
            assert abs(largest(found) - size) < 0.2, (name, size, found)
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
        from clean import key_background
        for stem, check in json.loads((args.run / args.cleaned / "checks.json").read_text()).items():
            left, top, right, bottom = check["raw_box"]
            rgb = np.asarray(Image.open(args.run / "raw" / f"{stem}.png").convert("RGB"))
            box = np.s_[top:bottom, left:right]
            print(stem)
            for name, sizes in (("outline", outline_sizes(key_background(rgb)[0][box])), ("figure", figure_sizes(rgb[box]))):
                if not sizes:
                    print(f"  {name:8} has no steps to measure")
                    continue
                listed = ", ".join(f"{size:.1f} ({score:.2f}) {(bottom - top) / size:.0f} rows" for size, score in sizes)
                print(f"  {name:8} takes {largest(sizes):.1f}: {listed}")
