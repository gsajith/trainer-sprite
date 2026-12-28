# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==13.0.0", "numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Turn a raw picture of a large group, five or more people, into one clean sprite. clean_group.py does it for two to four.

  cleaned_large(image, people)   the sprite as the bytes of a PNG, and what was found
  room_for(people, width, height)   the most rows and columns of the sprite
  uv run clean_large.py --self-test   checks it on generated pictures, through finish()

Everybody is read as one scene on one grid, wherever they stand, so nobody can be put in the wrong place or left out. The scene
then comes down to its size as a whole. Rows and columns that show least go, and an eye that went with them is put back.
people only sets the size and what counts as a speck. The number that comes with a drawing can be too low, so whoever has eyes stays
whatever it says.

A picture whose blocks can't be found, or that takes too long, is scaled down in a plain way. So nearly any picture gives a sprite.
"""
import argparse, io, sys, time

import numpy as np
from PIL import Image
from scipy import ndimage

from clean import SPECK, TINT, NoFigure, crop, fewest_colors, figures, opaque, style
from clean_group import COLORS, FINEST, SETTINGS, covered, eye_pairs, face_at, skins
from snap import FACE, LOST, RARITY, bend, block_votes, free_lines, in_shades, read_blocks

WIDE, SQUARE = (128, 256), (192, 192)  # the most rows and columns, for a picture wider than tall and for any other
MOST_COLORS = 4 * COLORS  # what four people have
MOST_SECONDS = 30  # for the cleanup. Then the picture is scaled down in a plain way. vercel.json stops a request at 60
KEYS = ((255, 0, 255), (0, 255, 0))  # the backgrounds asked for (generate.py)
NEAR_KEY = 60  # on each channel. The models miss the exact color by less
KEY_RIM = 90  # and this far off is still background, as in clean.py
JOINED = 3  # pixels a figure's parts may be apart, and that an outline may be blended with the background
OTHER_KEY = 0.6  # of the border has to be of one color for that to be the background
MOST_FACES = 500  # people whose eyes are looked after
DUST = 0.001  # of the largest figure. Nobody is that small, whoever else is in the picture
SIZES = np.arange(3, 45, 0.1)  # block sizes to try, in pixels. The more people, the finer a model draws
MOST_CELLS = 4 * FINEST  # that many blocks take 1.1 GB of the function's 2
EYE = 20 * FACE  # how much more a cell of an eye counts than one of a coat when lines go
MOST_SKINS = 12  # skin colors that are sure to stay


class TooSlow(Exception):
    """The cleanup has had its time."""


class TooFine(Exception):
    """More blocks than the cleanup has the memory for."""


def room_for(people, width, height):
    """The most rows and columns of the sprite of this many people, from a picture of this size."""
    tall, wide = WIDE if width > height else SQUARE
    return min(tall, 96 + 4 * people), min(wide, max(144, 24 * people))


def background(rgb):
    """Where the background is. Nowhere, when the people cover all of the picture.

    The magenta or green that was asked for counts wherever it is, because a crowd can cover the whole border.
    """
    apart = [np.abs(rgb.astype(np.int16) - np.array(key, np.int16)).max(axis=2) for key in KEYS]
    asked = min(range(len(KEYS)), key=lambda n: -np.count_nonzero(apart[n] < NEAR_KEY))
    there = apart[asked] < NEAR_KEY
    if np.concatenate([there[0], there[-1], there[:, 0], there[:, -1]]).mean() < 0.5:
        labels, _, _, flat = figures(rgb)
        # Another even color along the border, and more of it than of the key, which is then only on somebody's clothes.
        if flat >= OTHER_KEY and (labels == 0).mean() > there.mean():
            return labels == 0
    near = apart[asked] < KEY_RIM
    red, green, blue = np.moveaxis(rgb.astype(np.int16), 2, 0)
    tint = np.minimum(red, blue) - green if KEYS[asked][0] else green - np.maximum(red, blue)
    # Blends with an outline are further off. Only beside the background, as somebody in a crowd can wear green on green.
    return near | (tint > TINT) & ndimage.binary_dilation(near, iterations=JOINED)


def scene(rgb, people):
    """The number of the figure each pixel is of, 0 for none, and the numbers of those that are specks unless they have eyes.

    A speck is measured against one person's share of all the pixels, because the largest figure can be everybody. The share is
    taken from twice the number of people, which can be too low, and is no more than the largest figure.
    """
    solid = ~background(rgb)
    labels, _ = ndimage.label(ndimage.binary_dilation(solid, iterations=JOINED))
    labels[~solid] = 0
    sizes = np.bincount(labels.ravel())
    sizes[0] = 0  # the background
    labels[(sizes <= DUST * sizes.max())[labels]] = 0
    return labels, np.flatnonzero(sizes <= SPECK * min(sizes.sum() / (2 * people), sizes.max()))


def without_specks(cells, lines, labels, specks, pairs):
    """The cells without the specks in which no eyes were found."""
    rows, columns = lines
    middle = [np.minimum((part[:, :-1] + part[:, 1:]) // 2, most - 1) for part, most in ((rows, labels.shape[0]), (columns, labels.shape[1]))]
    of = labels[middle[0].T, middle[1]]  # the figure of each cell
    seen = [of[top:bottom, left:round(2 * x - left)].ravel() for _, x, _, top, left, bottom in pairs]
    gone = np.setdiff1d(specks[specks > 0], np.concatenate([*seen, [0]]))
    cells = cells.copy()
    cells[np.isin(of, gone)] = 0
    return cells


def thinned(cells, weight, count):
    """The rows to keep for this many: in each even stretch the ones most like the next go. The first and the last hold the outline."""
    n = len(cells)
    if count >= n:
        return np.arange(n)
    if count < 3:
        return np.linspace(0, n - 1, count).round().astype(int)
    clear, color = cells[..., 3] == 0, cells[..., :3].astype(float)
    apart = np.minimum(np.linalg.norm(color[1:] - color[:-1], axis=2), LOST)
    apart = np.where(clear[1:] != clear[:-1], LOST, np.where(clear[1:], 0, apart))
    after = (apart * weight[:-1]).sum(axis=1)  # what is lost with each row but the last
    cuts = np.linspace(1, n - 1, n - count + 1).round().astype(int)  # array_split has the longer stretches first, which makes who is there wider
    return np.delete(np.arange(n), [start + after[start:stop].argmin() for start, stop in zip(cuts, cuts[1:])])


def kept_lines(cells, pairs, faces, rows, columns):
    """Which rows and columns stay when the scene comes down to this many."""
    weight = np.where(covered(cells.shape[:2], faces), FACE, 1.0)
    for top, bottom, sides, wide in pairs:
        for left in sides:
            weight[top:bottom, left:left + wide] = EYE
    down = thinned(cells, weight, rows)
    return down, thinned(cells[down].transpose(1, 0, 2), weight[down].T, columns)


def with_eyes(down, across, cells, pairs):
    """For each cell of the sprite the row and the column it comes from, with both eyes of every face alike and there.

    Lines that go through the whole scene can take a pupil or its white from one eye and not from the other. So the cells around
    the eyes choose anew what they show, in mirrored pairs: the pupils first, then skin between them, their whites, and the rest.
    """
    rows, columns = (np.array(part) for part in np.meshgrid(down, across, indexing="ij"))
    white = (cells[..., 3] > 0) & (cells[..., :3].min(axis=2) > 150) & (np.ptp(cells[..., :3], axis=2) < 60)
    scale = len(across) / cells.shape[1]
    for top, bottom, (left, right), wide in reversed(pairs):  # the surest last, over the others
        x = np.flatnonzero((across >= left - 1) & (across <= right + wide))
        y = np.flatnonzero((down >= top) & (down < bottom))
        if len(x) < 2:
            continue
        if not len(y):
            y = np.abs(down - (top + bottom - 1) / 2).argmin(keepdims=True)
            rows[np.ix_(y, x)] = (top + bottom - 1) // 2
        half = (right + wide - left + 3) // 2  # columns from the skin beside an eye to the middle, which counts for both sides
        whites = white[top:bottom].any(axis=0)
        stays = max(1, round(wide * scale))

        def order(out):
            """When this column, so many from the outer side, gets its place."""
            if 1 <= out <= wide:
                return 0 if out <= stays else 3
            if out == half - 1:
                return 1
            beside = out in (0, wide + 1) and whites[[left - 1 + out, right + wide - out]].any()
            return 2 if beside else 4 + abs(out - wide - 1) / 100

        chosen = set()
        for out in sorted(range(half), key=order):
            pair = {left - 1 + out, right + wide - out}
            if len(chosen | pair) <= len(x):
                chosen |= pair
            elif len(chosen) < len(x) and out == half - 1:
                chosen.add(min(pair))
        for middle in sorted(range(left, right + wide), key=lambda at: abs(at - (left + right + wide - 1) / 2)):
            if len(chosen) == len(x):
                break
            chosen.add(middle)
        if len(chosen) == len(x):
            columns[np.ix_(y, x)] = sorted(chosen)
    return rows, columns


def size_in(room, tall, wide):
    """The rows and columns of a scene of this shape, no larger than it is and no larger than the room."""
    scale = min(1, room[0] / tall, room[1] / wide)
    return max(1, round(tall * scale)), max(1, round(wide * scale))


def cleaned_cells(rgb, labels, specks, people, room, in_time):
    """The sprite's cells from the blocks the model drew. in_time is called between the steps, and raises TooSlow."""
    mask = labels > 0
    lines = free_lines(rgb, mask, SIZES)
    in_time()
    cells = (len(lines[0]) - 1) * (len(lines[1]) - 1)
    if cells > MOST_CELLS:
        raise TooFine
    lines = bend(rgb, mask, *lines, quick=True)
    in_time()
    # Twice as many as people, because an elbow can look more like a face than a real one does, and the number can be too low.
    most = 2 * min(max(people, 20), MOST_FACES)

    def mouths(cells):
        return covered(cells.shape[:2], [face_at(cells, *pair) for pair in eye_pairs(cells, most)], mouths=True)

    shades = int(np.clip(256 * FINEST // cells, 64, 256))  # more would need gigabytes
    cells = read_blocks(rgb, mask, *lines, rarity=RARITY, shades=shades, faces=mouths, quick=True)
    in_time()
    cells = crop(without_specks(cells, lines, labels, specks, eye_pairs(cells, 2 * MOST_FACES)))
    found = eye_pairs(cells, most)
    faces = [face_at(cells, *pair) for pair in found]
    pairs = []
    for _, x, apart, top, left, bottom in found:
        pairs.append((top, bottom, (left, left + apart), round(2 * (x - left)) - apart))
    kept = with_eyes(*kept_lines(cells, pairs, faces, *size_in(room, *cells.shape[:2])), cells, pairs)
    in_time()
    sprite = style(cells, "trainer", skins(faces)[:MOST_SKINS], SETTINGS | {"colors": MOST_COLORS}, kept, covered(cells.shape[:2], faces))
    in_time()
    return sprite


def plain_cells(rgb, mask, room):
    """The scene scaled down: the most common of 64 colors in each block."""
    rows, columns = size_in(room, *mask.shape)
    palette, found = in_shades(rgb[mask], MOST_COLORS, quick=True)
    shade = np.full(mask.shape, len(palette))
    shade[mask] = found
    votes, pixels = block_votes(shade, len(palette), *(np.linspace(0, n, count + 1).round().astype(int) for n, count in zip(mask.shape, (rows, columns))), rim=0)
    drawn = votes.sum(axis=2)
    solid = drawn > pixels / 2
    if not solid.any():  # a few thin strokes
        solid = drawn > 0
    cells = np.zeros((rows, columns, 4), np.uint8)
    cells[solid] = np.append(palette, np.full((len(palette), 1), 255), axis=1)[votes[solid].argmax(axis=1)]
    return fewest_colors(cells, MOST_COLORS)


def cleaned_large(image, people):
    """The sprite of an open picture of a large group as the bytes of a PNG, and what was found. It writes no file."""
    end, room, rgb = time.monotonic() + MOST_SECONDS, room_for(people, *image.size), np.asarray(opaque(image))

    def in_time():
        if time.monotonic() > end:
            raise TooSlow

    labels, specks = scene(rgb, people)
    mask = labels > 0
    if not mask.any():
        raise NoFigure("no figure in the picture")
    ys, xs = np.flatnonzero(mask.any(axis=1)), np.flatnonzero(mask.any(axis=0))
    box = np.s_[ys[0]:ys[-1] + 1, xs[0]:xs[-1] + 1]
    rgb, mask, labels = rgb[box], mask[box], labels[box]
    try:
        cells, plain = cleaned_cells(rgb, labels, specks, people, room, in_time), False
    except Exception as error:  # whatever it is, a sprite comes back. Its message could hold something of the picture
        print("scaled down in a plain way:", type(error).__name__, file=sys.stderr)
        cells, plain = plain_cells(rgb, mask, room), True
    file, sprite = io.BytesIO(), crop(cells)
    Image.fromarray(sprite).save(file, "PNG")
    # A crowd has no height of its own to be wrong. Its shape is that of the scene, which came down as a whole.
    return file.getvalue(), {"figure": [sprite.shape[1], len(sprite)], "right_height": True, "right_ratio": True, "plain": plain}


STEP = 24  # cells from one person to the next, who are 22 wide
SHIRTS = ((200, 40, 40), (40, 160, 60), (230, 190, 60), (90, 170, 200), (240, 240, 240), (150, 80, 170))


def people_drawn(size, block, places, tall=60, key=KEYS[0], fine=1):
    """A raw picture of people at these places, each the column of the left side and the row of the feet in cells, and its scene in cells.
    With fine they are drawn with only every so many of their own rows and columns."""
    from finish import person

    rng = np.random.default_rng(5)
    cells = np.zeros((size[1] // block + 1, size[0] // block + 1, 4), np.uint8)
    for n, (left, foot) in enumerate(places):
        one = np.dstack([person(tall, SHIRTS[n % len(SHIRTS)], (60, 90, 150), rng), np.full((tall, 22), 255)])[::fine, ::fine]
        part = cells[max(0, foot - len(one)):foot, left:left + one.shape[1]]
        part[:] = one[len(one) - len(part):, :part.shape[1]]
    big = cells.repeat(block, 0).repeat(block, 1)[:size[1], :size[0]]
    raw = np.where(big[..., 3:] > 0, big[..., :3], np.array(key, np.uint8))
    return raw, cells


def in_rows(count, rows, step=STEP, down=26):
    """Places of this many people in so many rows, the furthest first. Every second row is half a step aside."""
    each = -(-count // rows)
    return [(2 + n % each * step + n // each % 2 * step // 2, 62 + n // each * down) for n in range(count)]


def self_test():
    import clean_large as module  # the one finish() uses, and not this script
    import finish as f

    def finished(raw, people, ending="PNG"):
        file = io.BytesIO()
        Image.fromarray(raw).save(file, ending, **({"lossless": True} if ending == "WEBP" else {}))
        made = f.finish(file.getvalue(), "trainer", people)
        sprite, scaled = (np.asarray(Image.open(io.BytesIO(data)).convert("RGBA")) for data in (made.sprite, made.scaled))
        # As large as its room at most, nothing empty around it, and in the large copy every pixel a square, in the middle.
        room, (tall, wide) = room_for(people, raw.shape[1], raw.shape[0]), sprite.shape[:2]
        assert tall <= room[0] and wide <= room[1] and crop(sprite).shape == sprite.shape and made.problem is None, (people, sprite.shape, room)
        side = f.SCALED // max(tall, wide)
        top, left = (f.SCALED - side * tall) // 2, (f.SCALED - side * wide) // 2
        expected = np.zeros((f.SCALED, f.SCALED, 4), np.uint8)
        expected[top:top + side * tall, left:left + side * wide] = sprite.repeat(side, 0).repeat(side, 1)
        assert side >= 4 and np.array_equal(scaled, expected), (people, "the large copy", side)
        return sprite

    def missing(sprite, cells, places, tall=60, fine=1):
        """Who isn't where they were drawn: nothing in the color of the shirt is at its place."""
        ys, xs = np.where(cells[..., 3] > 0)
        down, across = len(sprite) / (ys.max() + 1 - ys.min()), sprite.shape[1] / (xs.max() + 1 - xs.min())
        assert abs(down / across - 1) < 0.06 or min(sprite.shape[:2]) < 20, ("squeezed", down, across)
        gone = []
        for n, (left, foot) in enumerate(places):
            y, x = (foot - (tall - 24) / fine - ys.min()) * down, (left + 11 / fine - xs.min()) * across
            near = sprite[max(0, int(y) - 2):int(y) + 3, max(0, int(x) - 1):int(x) + 2]
            shirt = np.array(SHIRTS[n % len(SHIRTS)])
            if not ((near[..., 3] > 0) & (np.abs(near[..., :3] - shirt * 0.87).max(axis=2) < 50)).any():
                gone.append(n)
        return gone

    def clear_at(sprite, cells, points):
        """Those of these cells of the scene, each a column and a row, where the sprite has nobody, not even a column aside."""
        ys, xs = np.where(cells[..., 3] > 0)
        scale = len(sprite) / (ys.max() + 1 - ys.min())
        spots = [(int((y - ys.min()) * scale), int((x - xs.min()) * scale)) for x, y in points]
        return [point for point, (y, x) in zip(points, spots) if not sprite[y, max(0, x - 1):x + 2, 3].any()]

    def eyes_lost(sprite, cells, places, tall=60):
        """Whose two eyes aren't both there, and equally wide."""
        ys, xs = np.where(cells[..., 3] > 0)
        scale, lost = sprite.shape[1] / (xs.max() + 1 - xs.min()), []
        for n, (left, foot) in enumerate(places):
            top, bottom = (round((foot - tall + row - ys.min()) * scale) for row in (8, 13))
            start, end = (round((left + column - xs.min()) * scale) for column in (4, 18))
            dark = (sprite[top:bottom, start:end, :3].max(axis=2) < 60) & (sprite[top:bottom, start:end, 3] > 0)
            turns = np.flatnonzero(np.diff(np.r_[0, dark.any(axis=0), 0]))  # where each eye starts and ends
            if len(turns) != 4 or turns[1] - turns[0] != turns[3] - turns[2]:
                lost.append(n)
        return lost

    # The size follows the number of people, and the shape of the picture.
    for people, wide, square in ((5, (116, 144), (116, 144)), (8, (128, 192), (128, 192)), (11, (128, 256), (140, 192)), (21, (128, 256), (180, 192)),
                                 (24, (128, 256), (192, 192)), (900, (128, 256), (192, 192))):
        assert (room_for(people, 2304, 1152), room_for(people, 1536, 1536)) == (wide, square), people

    # Everybody stays, in place, in one row and in several, on both backgrounds. The number can be too low, too.
    for size, block, count, rows, fine, said in (
            ((1536, 768), 10, 5, 1, 1, 5), ((1024, 1024), 8, 5, 2, 1, 5), ((1536, 768), 6, 14, 2, 1, 14), ((2304, 1152), 6, 14, 1, 1, 14),
            ((1536, 768), 5, 21, 2, 1, 21), ((2304, 1152), 4, 20, 1, 1, 18), ((1536, 1536), 6, 21, 3, 1, 21), ((1536, 768), 5, 40, 4, 1, 40),
            ((2304, 1152), 4, 40, 1, 2, 40), ((2304, 1152), 5, 100, 6, 1, 100), ((2304, 1152), 5, 100, 1, 6, 100)):
        places = in_rows(count, rows, -(-STEP // fine))
        raw, cells = people_drawn(size, block, places, key=KEYS[count % 2], fine=fine)
        case = size, count, rows
        assert places[-1][1] * block <= size[1] and max(left for left, _ in places) * block + 22 * block // fine <= size[0], (case, "off the picture")
        sprite = finished(raw, said)
        assert not (gone := missing(sprite, cells, places, fine=fine)), (case, "gone", gone, sprite.shape)
        if sprite.shape[1] >= 14 / 22 * np.ptp(np.flatnonzero(cells[..., 3].any(axis=0))) and fine == 1:
            assert not (lost := eyes_lost(sprite, cells, places)), (case, "eyes of", lost)

    # Every row stands a little further aside, so a line that misses one face's eyes goes through another's.
    places = [(2 + n % 14 * STEP + n // 14 * 3, 62 + n // 14 * 26) for n in range(112)]
    raw, cells = people_drawn((2304, 1152), 4, places)
    assert not (lost := eyes_lost(finished(raw, 112), cells, places)), ("eyes in a crowd", lost)

    # One person apart from 20 who touch stays, at 5% of their pixels, and a real speck goes. A lossless WebP, which the drawing step
    # sends, gives the same.
    touching = in_rows(20, 1, step=22)
    apart = [*touching, (touching[-1][0] + 34, 62)]
    raw, cells = people_drawn((2304, 1152), 4, apart)
    raw[700:722, 1000:1022] = (40, 90, 200)
    sprite = finished(raw, 21)
    assert not (gone := missing(sprite, cells, apart)), ("apart from the others", gone)
    assert np.array_equal(sprite, finished(raw, 21, "WEBP")), "another sprite of the same picture as a WebP"

    # Fourteen small children apart from 20 tall people stay, though the number is far too low and each is less than its speck.
    tall_ones = in_rows(20, 1, down=0)
    raw, cells = people_drawn((2304, 1152), 4, [(left, 250) for left, _ in tall_ones], tall=240)
    child = f.person(20, *f.CLOTHES[3], np.random.default_rng(1))[:, 5:17]
    spots = [(490 + n % 5 * 15, 60 + n // 5 * 40) for n in range(14)]
    for left, top in spots:
        cells[top:top + 20, left:left + 12] = np.dstack([child, np.full((20, 12), 255)])
        raw[top * 4:top * 4 + 80, left * 4:left * 4 + 48] = child.repeat(4, 0).repeat(4, 1)
    assert not (gone := clear_at(finished(raw, 5), cells, [(left + 6, top + 10) for left, top in spots])), ("children taken for specks", gone)
    # And 200 people who stand apart are no specks of one another.
    crowd = [(2 + n % 40 * 14, 20 + n // 40 * 24) for n in range(200)]
    raw, cells = people_drawn((2304, 1152), 4, crowd, fine=3)
    assert not (gone := clear_at(finished(raw, 5), cells, [(left + 4, foot - 10) for left, foot in crowd])), ("of 200 people", gone)

    # On another background than the one asked for that goes, and the green clothes of somebody don't.
    raw, cells = people_drawn((1536, 768), 5, in_rows(14, 1), key=(250, 250, 250))
    raw[250:290, 500:520] = (30, 230, 50)
    sprite, usual = finished(raw, 14), crop(cells)
    assert abs((sprite[..., 3] > 0).mean() - (usual[..., 3] > 0).mean()) < 0.05, "a white background stayed, or people went with it"

    # Somebody in green on green keeps it, though a blend with the background has the same tint.
    raw, cells = people_drawn((1536, 768), 10, in_rows(5, 1), key=KEYS[1])
    assert crop(cells)[..., 3].astype(bool).sum() <= 1.02 * (finished(raw, 5)[..., 3] > 0).sum(), "green clothes taken for the background"

    # People over the whole picture: nothing is clear. With a gap between them only that is, and nobody at the edge is taken for it.
    full = [(left, foot) for foot in range(30, 200, 30) for left in range(0, 300, 22)]
    raw, _ = people_drawn((1320, 660), 5, full)
    assert not (raw == KEYS[0]).all(axis=2).any() and (finished(raw, 60)[..., 3] > 0).all(), "a hole in a crowd that fills the picture"
    raw[300:400, 600:700] = KEYS[0]
    clear = finished(raw, 60)[..., 3] == 0
    assert 0.5 < clear.mean() / (100 * 100 / raw[..., 0].size) < 1.5, ("a gap in the crowd", clear.mean())

    # A group taller than wide keeps its shape, in a square picture and in a wide one.
    for size in ((1280, 1280), (2304, 1152)):
        places = in_rows(8, 4, down=36)
        raw, cells = people_drawn(size, 6, places)
        sprite = finished(raw, 8)
        assert len(sprite) > 1.5 * sprite.shape[1] and not missing(sprite, cells, places), (size, "squeezed", sprite.shape)

    # Stopped by the clock or by an error, a sprite with everybody in it comes back all the same.
    places = in_rows(21, 2)
    raw, cells = people_drawn((1536, 768), 5, places)
    whole = finished(raw, 21)
    for name, value in (("MOST_SECONDS", -1), ("free_lines", lambda *_: [][0])):
        usual = getattr(module, name)
        setattr(module, name, value)
        try:
            plain = finished(raw, 21)
        finally:
            setattr(module, name, usual)
        assert not np.array_equal(plain, whole), (name, "didn't stop the cleanup")
        assert not (gone := missing(plain, cells, places)), (name, "gone", gone)
    # Neither a plain shape nor a hair-thin line has blocks to find.
    for part in (np.s_[100:400, 300:900], np.s_[200:201, 100:900]):
        raw = np.full((768, 1536, 3), KEYS[0], np.uint8)
        raw[part] = (90, 90, 90)
        finished(raw, 5)
    try:
        finished(np.full((768, 1536, 3), KEYS[0], np.uint8), 5)
        raise AssertionError("a sprite of nobody")
    except f.Refused as why:
        assert str(why) == "no figure in the picture", why
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--self-test", action="store_true", required=True)
    p.parse_args()
    self_test()
