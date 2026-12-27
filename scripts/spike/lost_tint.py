# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy"]
# ///
"""For a color fix: the sprites where many pixels turn from a color into grey or black. The list goes
in the message that asks for approval.

  uv run lost_tint.py --before DIR --after DIR [--pixels 40]
      compares the sprites of the same name, such as the main/standard and branch/standard folders
      same_as_main.py --out leaves
  uv run lost_tint.py --self-test
"""
import argparse, tempfile
from pathlib import Path

import numpy as np
from PIL import Image

from pictures import named

# How far apart a pixel's channels are: at least TINTED before it counts as a color, at most GREY after.
TINTED, GREY = 8, 4


def lost(before, after):
    """How many pixels seen in both RGBA sprites had a tint and lost it."""
    spread = lambda sprite: sprite[..., :3].max(axis=2).astype(int) - sprite[..., :3].min(axis=2)
    seen = (before[..., 3] > 0) & (after[..., 3] > 0)
    return int((seen & (spread(before) >= TINTED) & (spread(after) <= GREY)).sum())


def listed(before, after, pixels):
    """A line per sprite with more than that many pixels losing their tint, the most first, then what couldn't be compared."""
    names = sorted({f.name for folder in (before, after) for f in folder.glob("*.png")})
    if not names:
        raise SystemExit(f"no sprites in {before} or {after}")
    found, apart = [], []
    for name in names:
        if not ((before / name).exists() and (after / name).exists()):
            apart.append(f"{name}: in one folder only")
            continue
        old, new = (np.asarray(Image.open(folder / name).convert("RGBA")) for folder in (before, after))
        if old.shape != new.shape:
            apart.append(f"{name}: not the same size, look at it")
        elif (count := lost(old, new)) > pixels:
            found.append((count, name))
    lines = [f"{named(name.removesuffix('.png'), name.removesuffix('.png'))}: {count} pixels" for count, name in sorted(found, reverse=True)]
    return [f"{len(found)} of {len(names)} sprites lose the tint of more than {pixels} pixels", *lines, *apart]


def self_test():
    brown, grey, cream = (90, 55, 35, 255), (60, 60, 60, 255), (250, 249, 245, 255)

    def sprite(color, rows):
        made = np.zeros((80, 80, 4), np.uint8)
        made[:rows, :10] = color
        return made

    assert lost(sprite(brown, 5), sprite(grey, 5)) == 50 and lost(sprite(brown, 5), sprite((0, 0, 0, 255), 5)) == 50
    assert not lost(sprite(brown, 5), sprite(brown, 5)) and not lost(sprite(cream, 5), sprite(grey, 5))
    assert not lost(sprite(brown, 5), sprite(grey, 0)), "a pixel that is gone"
    with tempfile.TemporaryDirectory() as tmp:
        before, after = Path(tmp, "before"), Path(tmp, "after")
        before.mkdir(), after.mkdir()
        for name, rows in (("some", 5), ("most", 8), ("forty", 4)):
            Image.fromarray(sprite(brown, rows)).save(before / f"{name}.png")
            Image.fromarray(sprite(grey, rows)).save(after / f"{name}.png")
        Image.fromarray(sprite(brown, 5)).save(before / "gone.png")
        assert listed(before, after, 40) == ["2 of 4 sprites lose the tint of more than 40 pixels", "most: 80 pixels",
                                             "some: 50 pixels", "gone.png: in one folder only"], listed(before, after, 40)
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--before", type=Path)
    p.add_argument("--after", type=Path)
    p.add_argument("--pixels", type=int, default=40)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    elif not (args.before and args.after):
        p.error("--before and --after are required")
    else:
        print(*listed(args.before, args.after, args.pixels), sep="\n")
