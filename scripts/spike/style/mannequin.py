# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy"]
# ///
"""Turn picked reference sprites into mannequins, in two treatments, and draw the sheets to pick from.

  uv run mannequin.py --examples DIR --out DIR
      writes KIND-1A.png to KIND-3B.png at true size and options-KIND.png, exits 1 if a check fails
  uv run mannequin.py --self-test
      checks the drawing and the pass rules on a small drawn figure

A is plain: one grey inside the source's outline. B is shaded: three greys that follow the source's
own light, middle and dark areas, with two pupils and a mouth. The picks and their hand marks are in
mannequins.json. The output derives from the reference sprites, so it never goes in the repo.
"""
import argparse, json, sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

import sprites as s
from build import CANVAS, GREYS, picture
from measure import BLACK, edges, hue, runs, skin_shades, standing
from folders import outside_repo, refuses_repo

PICKS = json.loads((Path(__file__).parent / "mannequins.json").read_text())
PAPER = (170, 205, 220)  # tinted, so no grey of a mannequin blends into the sheet
ZOOM = {"trainer": 8, "overworld": 16}
SPECK = {"trainer": 5, "overworld": 2}  # a patch of one shade smaller than this takes the shade around it


def boxes(shape, marks):
    mask = np.zeros(shape, bool)
    for left, top, right, bottom in marks:
        mask[top:bottom + 1, left:right + 1] = True
    return mask


def strokes(shape, lines):
    im = Image.new("1", shape[::-1])
    for line in lines:
        ImageDraw.Draw(im).line([tuple(p) for p in line], fill=1)
    return np.array(im)


def one_area(a, b):
    """Shades of one material. Wider than measure.same_area: a shadow may drift in hue or lose it."""
    weak = max(np.ptp(a) / max(a.max(), 1), np.ptp(b) / max(b.max(), 1)) < 0.25
    if weak and min(a.mean(), b.mean()) > 0.5 * max(a.mean(), b.mean()):
        return True
    a, b = hue(a), hue(b)
    return None not in (a, b) and min(abs(a - b), 360 - abs(a - b)) <= 45


def tones(kind, sprite, chin):
    """0 light, 1 middle, 2 dark: each pixel against the lightest common shade of its color area.

    Head and body are judged apart, since hair and trousers can share a color. So is skin, which
    can share its hue with brown hair or a red top.
    """
    skin = [tuple(c) for c in skin_shades(sprite, chin, kind)[0]]
    out = np.zeros(sprite.shape[:2], int)
    lum, solid = s.light(sprite), sprite[..., 3] > 0
    for rows in (np.s_[:chin + 1], np.s_[chin + 1:]):
        px, part = sprite[rows], out[rows]
        colors, counts = np.unique(px[solid[rows]][:, :3], axis=0, return_counts=True)
        for color in colors:
            area = [c for c, n in zip(colors, counts) if n >= 0.02 * counts.sum() and one_area(c, color)
                    and (tuple(c) in skin) == (tuple(color) in skin)]
            top = max((c.mean() for c in area), default=color.mean())
            step = 2 if color.max() <= BLACK else np.digitize(-color.mean() / max(top, 1), [-0.85, -0.6])
            part[(px[..., :3] == color).all(axis=-1)] = step
    return out


def settle(tone, inside, smallest):
    """Give small patches the commonest shade around them, smallest first."""
    tone = np.where(inside, tone, -1)
    for size in range(1, smallest):
        for shade in range(3):
            labels, n = ndimage.label(tone == shade)
            for i in range(1, n + 1):
                patch = labels == i
                around = tone[ndimage.binary_dilation(patch) & ~patch]
                around = around[around >= 0]
                if patch.sum() <= size and len(around):
                    tone[patch] = np.bincount(around).argmax()
    return tone


def marks_of(kind, sprite, chin, pick):
    """Pupils and mouth. Overworld faces all follow the measured layout, trainer ones their source."""
    if kind == "trainer":
        return pick["pupils"], pick["mouth"]
    left, right = s.centre(sprite)
    return [[x, chin - up] for x in (left - 2, right + 2) for up in (3, 2)], [[left, chin], [right, chin]]


def draw(kind, sprite, chin, pick, shaded):
    """The mannequin on the source's own grid."""
    light, middle, dark, line, black = GREYS[kind]
    source = np.where(boxes(sprite.shape[:2], pick["erase"])[..., None], 0, sprite)
    solid = source[..., 3] > 0
    edge = edges(source)[1]
    is_black = source[..., :3].max(axis=-1) <= BLACK
    split = strokes(solid.shape, pick["lines"]) & solid & ~edge
    grey = np.full(solid.shape, light)
    if shaded:
        tone = tones(kind, sprite, chin)
        tone[boxes(solid.shape, pick["blank"])] = 0
        grey = np.array([light, middle, dark])[settle(tone, solid & ~edge & ~split, SPECK[kind])]
        pupils, mouth = marks_of(kind, sprite, chin, pick)
        for (x, y), shade in [(p, black) for p in pupils] + [(p, dark) for p in mouth]:
            grey[y, x] = shade
    # Where a held item was cut away, the new edge has no outline of its own yet.
    bare = edge & ~edges(sprite)[1]
    grey[edge | split] = line
    grey[(edge & is_black) | bare | (split & is_black)] = black
    out = np.zeros((*solid.shape, 4), np.uint8)
    out[..., :3], out[..., 3] = grey[..., None], 255
    out[~solid] = 0
    # A line pixel alone in its shade takes the other line shade.
    for _ in range(4):
        for x, y in strays(out):
            if edge[y, x] or split[y, x]:
                out[y, x, :3] = black if out[y, x, 0] == line else line
    return out


def on_canvas(kind, figure):
    side, feet = CANVAS[kind][:2]
    h, w = figure.shape[:2]
    canvas = np.zeros((side, side, 4), np.uint8)
    y, x = max(min(feet + 1, side) - h, 0), (side - w) // 2
    canvas[y:y + h, x:x + w] = figure
    return canvas


def strays(figure):
    """Pixels with no neighbour of their own color, corners counted."""
    h, w = figure.shape[:2]
    p = np.pad(figure.astype(int), ((1, 1), (1, 1), (0, 0)), constant_values=-1)
    alike = sum((p[1 + dy:h + 1 + dy, 1 + dx:w + 1 + dx] == figure).all(axis=-1)
                for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx)
    return [(int(x), int(y)) for y, x in zip(*np.where((figure[..., 3] > 0) & (alike == 0)))]


def heads_high(kind, figure, pick):
    """Measured on the drawing: down the middle of the jaw, the first line ends the head."""
    jaw = pick["lines"][0]
    low = [x for x, y in jaw if y == max(y for _, y in jaw)]
    first = len(figure) // 6  # below the outline of the hair
    is_line = figure[first:, sum(low) // len(low), 0] <= GREYS[kind][3]
    return len(figure) / (first + is_line.argmax())


def problems(kind, sprite, chin, pick, canvas):
    """The issue's pass rules a script can check. Counting arms is left to the eye."""
    ys, xs = np.where(canvas[..., 3] > 0)
    figure, found = canvas[ys.min():ys.max() + 1, xs.min():xs.max() + 1], []
    if canvas.shape != (CANVAS[kind][0],) * 2 + (4,):
        found.append(f"canvas is {canvas.shape}")
    if figure.shape != sprite.shape:
        found.append(f"figure is {figure.shape[:2]}, source is {sprite.shape[:2]}")
        return found
    if ndimage.label(figure[..., 3], np.ones((3, 3)))[1] != 1:
        found.append("more than one piece")
    if lone := strays(figure):
        found.append(f"stray pixels at {lone}")
    if abs(heads_high(kind, figure, pick) - len(sprite) / (chin + 1)) > 0.15:
        found.append(f"{heads_high(kind, figure, pick):.2f} heads high, source is {len(sprite) / (chin + 1):.2f}")
    if len(runs((figure[-4 if kind == "trainer" else -1:, :, 3] > 0).any(axis=0))) != 2:
        found.append("not two feet")
    if not all(figure[y, x, 3] for x, y in pick["hands"]):
        found.append("a hand is missing")
    return found


def sheet(kind, rows):
    """One row per source: the sprite, then A and B, each enlarged with the true size beside it."""
    side, zoom = CANVAS[kind][0], ZOOM[kind]
    big, gap = side * zoom, 24
    cell = (big + side + 3 * gap, big + 84)
    im = Image.new("RGB", (3 * cell[0], len(rows) * cell[1]), PAPER)
    pen = ImageDraw.Draw(im)
    for r, tiles in enumerate(rows):
        for c, (name, note, canvas) in enumerate(tiles):
            x, y = c * cell[0] + gap, r * cell[1] + 44
            pen.text((x, y - 38), name, fill="black", font_size=30)
            pen.rectangle((x - 1, y - 1, x + big, y + big), outline=(120, 150, 165))
            for scale, left in ((zoom, x), (1, x + big + gap)):
                p = picture(canvas, scale)
                im.paste(p, (left, y + big - p.height), p)
            pen.text((x, y + big + 6), note, fill="black", font_size=22)
    return im


def self_test():
    """A drawn figure holding a red ball goes through both treatments, then each pass rule is broken."""
    from selftest import NECK, PERSON, SHIRT, SKIN, BLACK as INK, draw as drawn
    person = drawn(PERSON)
    person[19, 9] = SHIRT  # a light fleck in the fold, which has to go
    person[0, person[0, :, 3] > 0] = NECK  # a colored outline on top, black elsewhere
    person[19, [5, 12]] = INK
    ball = np.pad(person, ((0, 0), (0, 4), (0, 0)))
    ball[17:21, 18:22] = ball[[17, 20], 17] = (200, 50, 50, 255)
    ball[18:20, 17] = SKIN  # where the ball hides the hand's outline
    lines = [[[4, 14], [13, 14]], [[4, 17], [4, 18]], [[13, 17], [13, 18]]]
    small = {"lines": lines, "erase": [[18, 17, 21, 20], [17, 17, 17, 17], [17, 20, 17, 20]],
             "blank": [[3, 9, 14, 13]], "hands": [[1, 18], [16, 18]]}
    # Three times the size, the same figure fits the trainer canvas.
    grow = lambda points: [[3 * v + 1 for v in p] for p in points]
    big = {"lines": [grow(line) for line in lines], "erase": [[54, 51, 65, 62], [51, 51, 53, 53], [51, 60, 53, 62]],
           "blank": [[9, 27, 44, 41]], "hands": grow(small["hands"]), "pupils": [[19, 32], [19, 33], [34, 32], [34, 33]], "mouth": [[26, 38], [27, 38]]}
    for kind, sprite, held, chin, pick in (
            ("overworld", person, ball, 13, small),
            ("trainer", person.repeat(3, 0).repeat(3, 1), ball.repeat(3, 0).repeat(3, 1), 41, big)):
        held[len(held) // 4, 0] = NECK  # alone among black, so it has to turn black
        light, middle, dark, line, black = GREYS[kind]
        cut = held.shape[1] - sprite.shape[1]
        plain, shaded = (draw(kind, held, chin, pick, how) for how in (False, True))
        assert not plain[:, -cut:].any() and not shaded[:, -cut:].any(), "the held item is still there"
        plain, shaded = plain[:, :-cut], shaded[:, :-cut]
        assert (plain[..., 3] == sprite[..., 3]).all(), "the outline moved"
        assert set(np.unique(plain[plain[..., 3] > 0][:, 0])) <= {light, line, black}
        assert set(np.unique(shaded[shaded[..., 3] > 0][:, 0])) == {light, middle, dark, line, black}
        edge, split = edges(sprite)[1], strokes(sprite.shape[:2], pick["lines"])
        outline = np.where(sprite[..., :3].max(axis=-1) <= BLACK, black, line)
        assert (plain[..., 0] == outline)[edge].all(), "the outline changed shade or is missing where the ball was"
        pupils, mouth = marks_of(kind, sprite, chin, pick)
        face = boxes(sprite.shape[:2], pick["blank"]) & (sprite[..., 3] > 0) & ~edge & ~split
        face[tuple(np.array(pupils + mouth).T[::-1])] = False
        assert (shaded[..., 0] == light)[face].all(), "the shaded face isn't blank"
        assert all(shaded[y, x, 0] == black and plain[y, x, 0] == light for x, y in pupils)
        assert all(shaded[y, x, 0] == dark and plain[y, x, 0] == light for x, y in mouth)
        for figure in (plain, shaded):
            canvas = on_canvas(kind, figure)
            assert problems(kind, sprite, chin, pick, canvas) == [], problems(kind, sprite, chin, pick, canvas)
        # Every rule has to notice its own fault.
        h, w = sprite.shape[:2]
        top, left = np.argwhere(canvas[..., 3] > 0).min(axis=0)
        hand_x, hand_y = pick["hands"][0]

        def broken(change):
            bad = canvas.copy()
            change(bad[top:top + h, left:left + w])
            return " ".join(problems(kind, sprite, chin, pick, bad))

        assert "stray" in broken(lambda f: f.__setitem__((h // 4, w // 2), (1, 2, 3, 255)))
        assert "hand" in broken(lambda f: f.__setitem__((hand_y, hand_x), 0))
        assert "source is" in broken(lambda f: f.__setitem__(np.s_[-1:], 0))
        assert "two feet" in broken(lambda f: f.__setitem__(np.s_[-4 if kind == "trainer" else -1:, w // 2:], 0))
        assert "piece" in broken(lambda f: f.__setitem__(np.s_[h // 2], 0))
        assert "canvas" in " ".join(problems(kind, sprite, chin, pick, canvas[:-1]))
        assert "heads high" in " ".join(problems(kind, sprite, chin - h // 8, pick, canvas))
    assert set(PICKS) - {"about"} == set(s.CELL) and all(len(PICKS[kind]) == 3 for kind in s.CELL)
    print("ok")


def main(examples, out):
    out.mkdir(parents=True, exist_ok=True)
    ok = True
    for kind in s.CELL:
        figures, chins = standing(examples, kind)
        rows = []
        for n, pick in enumerate(PICKS[kind], 1):
            sprite, chin = figures[pick["id"]], chins[pick["id"]]
            h, w = sprite.shape[:2]
            tiles = [(f"{n} source, {pick['build']}", f"{h / (chin + 1):.2f} heads high, {w}x{h}", on_canvas(kind, sprite))]
            for letter, name in (("A", "plain"), ("B", "shaded")):
                figure = draw(kind, sprite, chin, pick, letter == "B")
                canvas = on_canvas(kind, figure)
                found = problems(kind, sprite, chin, pick, canvas)
                ok &= not found
                print(f"{kind} {n}{letter}: {'; '.join(found) or 'ok'}")
                picture(canvas, 1).save(out / f"{kind}-{n}{letter}.png")
                tiles.append((f"{n}{letter} {name}", f"{heads_high(kind, figure, pick):.2f} heads high", canvas))
            rows.append(tiles)
        sheet(kind, rows).save(out / f"options-{kind}.png")
    return ok


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--examples", type=Path)
    p.add_argument("--out", type=outside_repo)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        refuses_repo(p, "--out")
        sys.exit(self_test())
    if not args.examples or not args.out:
        p.error("--examples and --out are needed")
    sys.exit(not main(args.examples, args.out))
