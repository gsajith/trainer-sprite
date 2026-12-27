# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy"]
# ///
"""The things that lost their color between two sets of sprites, the most visible first. A broom handle that turned
black or red goggles that turned brown stand near the top. The list goes in the first message about a change.

  uv run lost_colors.py --before DIR --after DIR
      compares the sprites of the same name, such as the main/standard and branch/standard folders
      same_as_main.py --out leaves. compare_settings.py puts the same lines on its sheet
  uv run lost_colors.py --self-test

A line is one color of the first sprite, with its close shades: how many pixels lost it and what share of it that is,
then its largest patches with the color they have now and where they are. "Left" is left on the picture. More pixels
and a larger change of color come first.

For trainers it also counts the eye whites that turned duller. An eye white is a small patch of white in the rows of
the face with a dark pixel to its left or right. A white jumper, a hat or the frame of white glasses is a large patch,
so it doesn't count. An earring or a glint on dark glasses still does.

Nothing here comes from the cleanup, neither its colors nor its way to find a face, so a fault there can't hide here.
"""
import argparse, tempfile
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

from pictures import named

FAR = 0.09  # distance from which a color is another color. The next step of one shade is closer
ALIKE = 0.14  # up to this distance two colors count as shades of one thing
HUE = 1.5  # what a difference in hue counts against one in lightness: red goggles that turn brown are as light as before
BLACK = 0.25  # below this lightness a color looks no darker
DIM = 0.15, 0.3  # hue counts for nothing below the first lightness and in full from the second, so two close navies stay close
SHIFT = 3  # pixels a figure may have moved, on top of the difference in size
LEAST = 6  # pixels a patch needs. Fewer are eyes and mouths, which are marked by eye (marks.md)
HEIGHTS = {"head": 0.3, "upper body": 0.56, "legs": 0.86, "feet": 1}  # where each part of a figure ends, of all rows
FACE = (0.1, 0.27)  # rows of a trainer's face, of all rows. Above are hats, below collars
WHITE, DARK = 0.85, 0.45  # least lightness of an eye white and most of a pupil
PLAIN = 0.075  # most color of an eye white
EYE = 8  # most pixels of one eye's white
DULLER = 0.05  # loss of lightness that shows


def oklab(colors):
    """Colors in Oklab, where equal distances look about equally far apart, with more weight on hue. Near black they aren't, so there all are one."""
    part = np.asarray(colors)[..., :3] / 255
    light = np.where(part > 0.04045, ((part + 0.055) / 1.055) ** 2.4, part / 12.92)
    cones = np.cbrt(light @ np.array([[0.4122, 0.2119, 0.0883], [0.5363, 0.6807, 0.2817], [0.0514, 0.1074, 0.6300]]))
    spots = cones @ np.array([[0.2105, 1.9780, 0.0259], [0.7936, -2.4286, 0.7828], [-0.0041, 0.4506, -0.8087]])
    light = spots[..., :1]
    hue = HUE * np.clip((light - DIM[0]) / (DIM[1] - DIM[0]), 0, 1)
    return np.concatenate([np.maximum(light, BLACK), spots[..., 1:] * hue], axis=-1)


def figure(sprite):
    ys, xs = np.where(sprite[..., 3] > 0)
    return sprite[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def pair(before, after):
    """Both figures at the size of the first, and how far to look for a pixel: a line may have moved unless the outlines match.

    The second is stretched to that size, or laid over the first where the most pixels are as they were: when a broom at
    the side is gone or the figure moved, the rest kept its size.
    """
    a, b = figure(before), figure(after)
    tall, wide = a.shape[:2]
    rows, columns = ((2 * np.arange(n) + 1) * had // (2 * n) for n, had in ((tall, len(b)), (wide, b.shape[1])))
    spots, solid = oklab(a), a[..., 3] > 0

    def kept(down, along):
        """How many pixels are as they were, with the second figure laid this far down and along."""
        here = slice(max(down, 0), min(down + len(b), tall)), slice(max(along, 0), min(along + b.shape[1], wide))
        there = slice(here[0].start - down, here[0].stop - down), slice(here[1].start - along, here[1].stop - along)
        near = ((spots[here] - colors[there]) ** 2).sum(axis=2) <= FAR ** 2
        return int((solid[here] & (b[there][..., 3] > 0) & near).sum()), here, there

    stretched, colors = b[rows][:, columns], oklab(b)
    best = (solid & (stretched[..., 3] > 0) & (np.linalg.norm(spots - oklab(stretched), axis=2) <= FAR)).sum()
    downs, alongs = (range(min(0, n - had) - SHIFT, max(0, n - had) + SHIFT + 1) for n, had in ((tall, len(b)), (wide, b.shape[1])))
    count, here, there = max((kept(down, along) for down in downs for along in alongs), key=lambda way: way[0])
    if count > best:
        laid = np.zeros_like(a)
        laid[here] = b[there]
        b = laid
    else:
        b = stretched
    return a, b, 0 if np.array_equal(a[..., 3] > 0, b[..., 3] > 0) else 1


def nearby(cells, reach):
    """The cells moved by up to reach rows and columns, one copy per move, with clear ones coming in at the rim."""
    padded = np.pad(cells, ((reach, reach), (reach, reach), (0, 0)))
    tall, wide = cells.shape[:2]
    return [padded[y:y + tall, x:x + wide] for y in range(2 * reach + 1) for x in range(2 * reach + 1)]


def commonest(colors):
    found, counts = np.unique(colors[:, :3], axis=0, return_counts=True)
    return "#%02X%02X%02X" % tuple(found[counts.argmax()].tolist())


def place(ys, xs, tall, wide):
    """Where on the figure these pixels are, in words."""
    column = np.median(xs) / wide
    side = "left" if column < 0.35 else "right" if column > 0.65 else "middle"
    top, middle, bottom = (next(name for name, end in HEIGHTS.items() if (y + 0.5) / tall <= end) for y in (ys.min(), np.median(ys), ys.max()))
    return f"{f'{top} to {bottom}' if ys.max() - ys.min() > tall / 4 and top != bottom else middle} {side}"


def distances(a, b, reach):
    """How far each pixel of one figure is from the closest color there or beside it in the other. 0 where it is clear."""
    spots = oklab(a)
    return (a[..., 3] > 0) * np.min([np.where(cells[..., 3] > 0, np.linalg.norm(spots - oklab(cells), axis=2), 1) for cells in nearby(b, reach)], axis=0)


def changed(before, after):
    """How many pixels of the first sprite have another color in the second."""
    return int((distances(*pair(before, after)) > FAR).sum())


def lost_colors(before, after):
    """A line per color of the first RGBA sprite that has patches of another color in the second, the most visible first."""
    a, b, reach = pair(before, after)
    solid, spots, apart = a[..., 3] > 0, oklab(a), distances(a, b, reach)
    lost = apart > FAR
    left, found = lost.copy(), []
    while left.any():
        colors, counts = np.unique(a[left][:, :3], axis=0, return_counts=True)
        alike = solid & (np.linalg.norm(spots - oklab(colors[counts.argmax()]), axis=2) < ALIKE)
        patches, count = ndimage.label(left & alike, np.ones((3, 3)))
        left &= ~alike
        where = sorted((np.where(patches == n) for n in range(1, count + 1)), key=lambda at: -len(at[0]))
        where = [at for at in where if len(at[0]) >= LEAST]
        if where:
            said = []
            for at in where[:3]:
                now = b[at][b[at][:, 3] > 0]
                said.append(f"{len(at[0])} to {commonest(now) if len(now) else 'clear'} ({place(*at, *solid.shape)})")
            pixels = (lost & alike).sum()
            found.append((sum(apart[at].sum() for at in where), f"{commonest(a[where[0]])} lost {pixels} pixels, {pixels / alike.sum():.0%}: " + ", ".join(said)))
    return [line for _, line in sorted(found, key=lambda one: -one[0])]


def eye_whites(sprite):
    """Where a trainer's eye whites are, on a figure cut to its pixels."""
    spots, solid, tall = oklab(sprite), sprite[..., 3] > 0, len(sprite)
    white = solid & (spots[..., 0] > WHITE) & (np.hypot(spots[..., 1], spots[..., 2]) < PLAIN)
    patches, _ = ndimage.label(white, np.ones((3, 3)))
    white &= np.bincount(patches.reshape(-1))[patches] <= EYE
    white[:int(FACE[0] * tall)] = white[int(np.ceil(FACE[1] * tall)):] = False
    beside = ndimage.binary_dilation(solid & (spots[..., 0] < DARK), np.ones((1, 3)))
    return white & np.isin(patches, patches[white & beside])


def duller_whites(before, after):
    """How many eye whites of the first sprite are darker in the second, and how many it has."""
    a, b, reach = pair(before, after)
    white = eye_whites(a)
    light = np.max([np.where(cells[..., 3] > 0, oklab(cells)[..., 0], 0) for cells in nearby(b, reach)], axis=0)
    return int((white & (light < oklab(a)[..., 0] - DULLER)).sum()), int(white.sum())


def described(before, after, trainer, most=5):
    """The lines for one sprite: the colors that went, then the eye whites. No lines when nothing worth one did."""
    lines = lost_colors(before, after)
    if len(lines) > most:
        lines[most:] = [f"and colors not listed: {len(lines) - most}"]
    dull, whites = duller_whites(before, after) if trainer else (0, 0)
    return lines + ([f"eye whites turned duller: {dull} of {whites}"] if dull else [])


def listed(before, after):
    """A block of lines per sprite that lost a color, then the sprites in one folder only."""
    names = sorted({f.name for folder in (before, after) for f in folder.glob("*.png")})
    if not names:
        raise SystemExit(f"no sprites in {before} or {after}")
    blocks, apart = [], []
    for name in names:
        if not ((before / name).exists() and (after / name).exists()):
            apart.append(f"{name}: in one folder only")
            continue
        stem = name.removesuffix(".png")
        if lines := described(*(np.asarray(Image.open(folder / name).convert("RGBA")) for folder in (before, after)), "_overworld_" not in stem):
            blocks.append("\n  ".join([named(stem, stem), *lines]))
    return [f"{len(blocks)} of {len(names)} sprites lost a color", *blocks, *apart]


def self_test():
    skin, hair, wood, red, wine, brown = (246, 164, 115), (90, 50, 30), (205, 148, 90), (200, 30, 30), (150, 25, 30), (110, 75, 50)
    ink, white, beige = (16, 16, 24), (250, 250, 250), (200, 190, 170)

    def person(broom=wood, shoes=(red, wine), eye=white, jumper=white, dark=ink):
        """80 rows with a face, a jumper, blue trousers, two shoes in two shades and a broom on the right."""
        made = np.zeros((80, 80, 4), np.uint8)
        made[:22, 20:40] = *hair, 255
        made[8:22, 23:37] = *skin, 255
        for x in (25, 32):
            made[14:17, x:x + 3] = *eye, 255
            made[14:17, x + 1] = *dark, 255
        made[22:44, 18:42], made[44:74, 20:40] = (*jumper, 255), (60, 90, 150, 255)
        made[24:42:3, 26] = *ink, 255  # buttons on the jumper
        for x in (20, 34):
            made[74:78, x:x + 6], made[78:80, x:x + 6] = (*shoes[0], 255), (*shoes[1], 255)
        made[30:78, 50:52] = *broom, 255
        return made

    same = person()
    assert described(same, same, True) == []
    fewer = np.delete(same, 60, axis=0)
    assert described(same, fewer, True) == [], ("a row less moves the others by up to one", described(same, fewer, True))
    assert lost_colors(same, person(broom=ink)) == ["#CD945A lost 96 pixels, 35%: 96 to #101018 (upper body to feet right)"], lost_colors(same, person(broom=ink))
    assert "to #AA5032" in lost_colors(same, person(shoes=((170, 80, 50), (170, 80, 50))))[0], "red to a brown as light as the red"
    assert changed(same, same) == 0 and changed(same, person(broom=ink)) == 96
    # Two shades of the shoes are one color, and the two shoes are two patches.
    shoes = lost_colors(same, person(shoes=(brown, brown)))
    assert shoes == ["#C81E1E lost 72 pixels, 100%: 36 to #6E4B32 (feet left), 36 to #6E4B32 (feet middle)"], shoes
    # The broom changes more than the trousers' one step, and black is black.
    both = person(broom=ink, shoes=((205, 40, 35), wine), dark=(8, 8, 8))
    assert len(lost_colors(same, both)) == 1, lost_colors(same, both)
    worse = lost_colors(same, person(broom=ink, shoes=(brown, brown)))
    assert [line[:7] for line in worse] == ["#CD945A", "#C81E1E"], worse
    broken = same.copy()  # a gap, whose rim has the color beside it
    broken[32:76, 50:52] = 0
    assert "84 to clear" in lost_colors(same, broken)[0], lost_colors(same, broken)
    without = person()
    without[:, 50:] = 0  # the broom is gone, and with it the right side of the figure
    for one, other in ((same, without), (same[:, ::-1], without[:, ::-1]), (same[::-1], without[::-1])):
        assert changed(one, other) == 96 and duller_whites(one, other)[0] == 0 and len(lost_colors(one, other)) == 1, lost_colors(one, other)
        assert "96 to clear" in lost_colors(one, other)[0] and lost_colors(other, one) == [], (lost_colors(one, other), lost_colors(other, one))
    left, right, hands = without.copy(), without.copy(), without.copy()
    for made, sides in ((left, (16,)), (right, (42,)), (hands, (16, 42))):
        for side in sides:
            made[30:40, side:side + 2] = (240, 240, 0, 255)
    # Moved from one side to the other, in a box of the same size, and gone on both sides.
    for one, other, count in ((left, right, 20), (right, left, 20), (hands, without, 40)):
        assert changed(one, other) == count and all(line.startswith("#F0F000") for line in lost_colors(one, other)), lost_colors(one, other)
    assert lost_colors(without, hands) == [], "new on both sides"
    navy = np.array([[0x1C, 0x20, 0x44], [0x18, 0x1C, 0x40]], np.uint8)
    assert np.linalg.norm(np.diff(oklab(navy), axis=0)) < FAR / 2, "two close navies"
    assert lost_colors(person(broom=(0, 0, 60)), person(broom=(8, 8, 8))) == [], "near black is black"
    taller = same.repeat(2, axis=0).repeat(2, axis=1)
    assert lost_colors(same, taller) == [], "the size alone"

    # The count must fail this one: eyes in beige. It must not count this one: only the jumper in beige.
    assert duller_whites(same, person(eye=beige)) == (12, 12), duller_whites(same, person(eye=beige))
    assert duller_whites(same, person(jumper=beige)) == (0, 12), duller_whites(same, person(jumper=beige))
    high = person()  # a jumper that reaches into the rows of the face
    high[18:22, 20:40] = *white, 255
    high[18:22, 30] = *ink, 255
    high[10, 28:31] = *white, 255  # and a plaster on the forehead
    assert eye_whites(figure(high)).sum() == 12, "a jumper or a plaster counted as eyes"
    with tempfile.TemporaryDirectory() as tmp:
        before, after = Path(tmp, "before"), Path(tmp, "after")
        before.mkdir(), after.mkdir()
        for name, made in (("99_a_trainer_1", person(eye=beige)), ("99_a_overworld_1", person(eye=beige)), ("99_a_trainer_2", same)):
            Image.fromarray(same).save(before / f"{name}.png")
            Image.fromarray(made).save(after / f"{name}.png")
        Image.fromarray(same).save(before / "gone.png")
        assert listed(before, after) == ["1 of 4 sprites lost a color", "99_a_trainer_1\n  eye whites turned duller: 12 of 12",
                                         "gone.png: in one folder only"], listed(before, after)
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--before", type=Path)
    p.add_argument("--after", type=Path)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    elif not (args.before and args.after):
        p.error("--before and --after are required")
    else:
        print(*listed(args.before, args.after), sep="\n")
