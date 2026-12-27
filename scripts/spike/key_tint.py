# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==13.0.0", "numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Take the key color out of a picture the local model drew on one, before clean.py makes the sprite. No model calls.

  uv run key_tint.py --raw FILE --out DIR
      writes DIR/FILE: the figure on the exact key color, for a look at this step alone
  uv run key_tint.py --self-test

The local model is asked for magenta or green and draws its own shade of it, a pinker magenta mostly. The distance rule
of clean.py then takes skin and beige with the background. So here the background goes by its tint: how far red and blue
lie over green, or green over the other two, as a share of the border's own tint. The figure then loses what tint it has,
so clean.py, which finds the background by the exact key, takes nothing off it. Clothes near the key's own hue
turn grey, and ones almost as vivid as the key go with the background, so pink and purple ones are drawn on green.
"""
import argparse, json, tempfile
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

from clean import cleaned, crop, drifting, key_background, trainer_figure
from folders import outside_repo, refuses_repo

WAYS = json.loads(Path(__file__).with_name("ways.json").read_text())
A_KEY = 90  # the least tint of a border that is a key at all. clean.py asks as much
HALF, REAL = 0.5, 0.8  # shares of the border's tint: over half may be background, and from REAL on it surely is
THICK = 12  # pixels, one and a half drawn blocks. The background's own blends and dots are thinner
POCKET = 96  # pixels of real key color that make an enclosed patch background
STRONG = 40  # tint of a dot that gets painted over. Weaker tint is only taken off, so dark red stays red


def on_key(saved):
    """Whether this saved result was drawn on a key color by the local model."""
    return WAYS.get(saved.get("way"), {}).get("on_key", False)


def tint(rgb, green):
    """How much of the key is in each pixel, below 0 for none."""
    r, g, b = np.moveaxis(np.asarray(rgb, int), -1, 0)
    return g - np.maximum(r, b) if green else np.minimum(r, b) - g


def around_thick(mask):
    """The parts of the mask that are thick both ways, and their edges."""
    return ndimage.binary_dilation(ndimage.binary_opening(mask, np.ones((THICK, THICK))), iterations=3)


def figure_mask(share):
    """True where the figure is, by each pixel's share of the border's tint."""
    real = share >= REAL
    near = share > HALF
    near &= real | ~around_thick(near & ~real)  # a thick patch of half the key is clothing
    labels, n = ndimage.label(near)
    near = np.isin(labels, 1 + np.flatnonzero(ndimage.sum(near & real, labels, range(1, n + 1)) >= POCKET))
    labels, n = ndimage.label(ndimage.binary_dilation(~near, iterations=3))
    if n == 0:
        return ~near
    return ~near & (labels == 1 + int(np.argmax(ndimage.sum(~near, labels, range(1, n + 1)))))  # specks go


def without_key(rgb):
    """The picture with its background in the exact key color and no trace of the key on the figure."""
    key = key_background(rgb)[1]
    green = bool(key[1] > key[0])
    most = tint(key, green)
    if most <= A_KEY:
        return rgb  # the model drew another background, which clean.py takes by its distance
    at = tint(rgb, green)
    figure = figure_mask(at / most)
    dots = figure & (at > STRONG)
    dots &= ~around_thick(dots)
    nearest = ndimage.distance_transform_edt(~(figure & (at <= STRONG)), return_distances=False, return_indices=True)
    out = rgb.astype(int)
    out[dots] = out[tuple(nearest)][dots]
    left = np.clip(tint(out, green), 0, None)
    for channel in (1,) if green else (0, 2):
        out[..., channel] -= left
    out[~figure] = (0, 255, 0) if green else (255, 0, 255)
    return out.astype(np.uint8)


def ready(raw, saved, folder):
    """The file to clean for this saved result: the raw picture, or for one on a key color a copy in folder without it."""
    if not on_key(saved):
        return raw
    with Image.open(raw) as image:
        rgb = np.asarray(image.convert("RGB"))
    Image.fromarray(without_key(rgb)).save(folder / raw.name)
    return folder / raw.name


def self_test():
    refuses_repo(p, "--out")
    assert on_key({"way": "K"}) and not on_key({"way": "J"}) and not on_key({"model": "a hosted one"})
    cells, solid = trainer_figure(78)
    rng = np.random.default_rng(4)
    size, edge = 9, 30
    figure, mask = (drifting(part, size, rng, False) for part in (cells, solid))
    whole = np.zeros((mask.shape[0] + 2 * edge, mask.shape[1] + 2 * edge), bool)
    whole[edge:-edge, edge:-edge] = mask
    inside = ndimage.binary_erosion(whole, iterations=8)
    coat = edge + 60 * size  # a row of the figure in one plain color, below the bag

    # The shades the model drew when asked for (255, 0, 255) and (0, 255, 0), and cloth of half their tint.
    for key, cloth, green in (((243, 80, 188), (150, 85, 150), False), ((10, 226, 4), (90, 150, 90), True)):
        clean_one = np.full((*whole.shape, 3), key, np.uint8)
        clean_one[whole] = figure[mask]
        clean_one[edge + 4 * size:edge + 20 * size][whole[edge + 4 * size:edge + 20 * size]] = (225, 190, 160)  # beige, near the pinker magenta
        clean_one[coat:coat + 8 * size][whole[coat:coat + 8 * size]] = (120, 25, 40)
        clean_one[~whole] = np.clip(clean_one[~whole] + rng.integers(-6, 7, (int((~whole).sum()), 3)), 0, 255)

        def found(rgb):
            """Where the figure is in what comes out, after checking that nothing on it has the key's tint."""
            out = without_key(rgb)
            there = (out != ((0, 255, 0) if green else (255, 0, 255))).any(axis=-1)
            assert tint(out[there], green).max() <= 0
            file = Path(tmp, "out.png")
            Image.fromarray(out).save(file)
            with Image.open(file) as image:
                sprite, checks = cleaned(image, "trainer")
            file.write_bytes(sprite)
            pixels = crop(np.asarray(Image.open(file).convert("RGBA")))
            assert tint(pixels[pixels[..., 3] > 0][:, :3], green).max() <= 15, "the sprite has the key's tint"
            assert checks["fits"] and checks["right_ratio"], checks
            return out, there

        with tempfile.TemporaryDirectory() as tmp:
            # A clean picture: the figure's own outline, and dark red stays red.
            out, there = found(clean_one)
            assert (there == whole).all(), (green, int((there != whole).sum()))
            assert np.abs(out[coat + 20, edge + 90].astype(int) - (120, 25, 25 if not green else 40)).max() <= 15, out[coat + 20, edge + 90]

            # Cloth of half the key's tint stays up to the outline, though it is far more than a dot. It turns grey, not a neighbour's color.
            dressed = clean_one.copy()
            cloth_at = np.zeros_like(whole)
            cloth_at[coat - 10 * size:coat, edge:edge + 160] = True
            cloth_at &= whole
            dressed[cloth_at] = cloth
            out, there = found(dressed)
            assert there[cloth_at].all(), (green, "clothing went with the background")
            assert np.abs(out[coat - 5 * size, edge + 80].astype(int) - min(cloth)).max() <= 1, (green, "clothing was painted over")

            # A pocket of the key, as inside a bent arm, goes. One of a weaker shade and a small spot of the key stay.
            y, x = edge + 45 * size, edge + 100
            pocket = clean_one.copy()
            pocket[y:y + 20, x:x + 20] = key
            assert not found(pocket)[1][y:y + 20, x:x + 20].any(), (green, "a pocket stayed")
            faint = (np.array(key) * 0.7 + 120 * 0.3).astype(np.uint8)
            for name, wide, color in (("weak", 10, faint), ("small", 8, key)):
                spot = clean_one.copy()
                spot[y:y + wide, x:x + wide] = color
                out, there = found(spot)
                assert there[y:y + wide, x:x + wide].all(), (green, name, "a hole in the figure")
                # Painted with a neighbour's color, not left as grey.
                around = clean_one[y - 6:y + wide + 6, x - 6:x + wide + 6].reshape(-1, 3).astype(int)
                around = around - np.clip(tint(around, green), 0, None)[:, None] * ((0, 1, 0) if green else (1, 0, 1))
                assert all((np.abs(around - color).max(axis=1) == 0).any() for color in out[y:y + wide, x:x + wide].reshape(-1, 3)), (green, name)

            # Loose specks go, and nothing but background is no figure.
            speck = clean_one.copy()
            speck[4:10, 4:10] = 0
            assert (found(speck)[1] == whole).all()
            assert (without_key(np.full((64, 64, 3), key, np.uint8)) == ((0, 255, 0) if green else (255, 0, 255))).all()

            # Only a picture from a way that draws on a key goes through this.
            raw = Path(tmp, "1-raw.png")
            Image.fromarray(clean_one).save(raw)
            Path(tmp, "copy").mkdir()
            assert ready(raw, {"way": "J"}, Path(tmp, "copy")) == raw == ready(raw, {}, Path(tmp, "copy"))
            copy = ready(raw, {"way": "K"}, Path(tmp, "copy"))
            assert (np.asarray(Image.open(copy)) == without_key(clean_one)).all() and copy.name == raw.name
            assert (np.asarray(Image.open(raw)) == clean_one).all()
    white = np.full((64, 64, 3), 250, np.uint8)
    white[20:40, 20:40] = (200, 60, 150)
    assert (without_key(white) == white).all()  # not a key, so clean.py's own rule takes it
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--raw", type=Path)
    p.add_argument("--out", type=outside_repo)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    elif not (args.raw and args.out):
        p.error("--raw and --out are required")
    else:
        args.out.mkdir(parents=True, exist_ok=True)
        Image.fromarray(without_key(np.asarray(Image.open(args.raw).convert("RGB")))).save(args.out / args.raw.name)
