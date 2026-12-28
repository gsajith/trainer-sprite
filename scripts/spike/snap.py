"""Read the grid a model drew on, and make the sprite smaller by whole rows and columns.

  snap(rgb, mask)      one color per drawn block, and the figure's centre line on that grid
  find_eyes(...)       the two pupils in the raw figure, mirrored about its centre line
  resize(...)          head and body at their own number of rows, columns in mirrored pairs
  reduce(...)          the same without a face to go by
  snap_freely(rgb, mask)      one color per drawn block of a pose that isn't mirrored
  free_lines, own_colors      the lines of such a pose, and each block in the model's own color
  bend(rgb, mask, rows, columns)  those lines, following the drawing block by block
  fit(cells, rows, columns)   that pose at another size, its face least changed

Models draw blocks of nearly one size, but the grid drifts by a few pixels across the picture. So
the lines are placed one by one, on the strongest edges about one block apart. Columns are placed
for both halves at once, outward from the centre line, which keeps a mirrored figure mirrored.
A pose that isn't mirrored gets its columns placed like its rows.
"""
from typing import NamedTuple

import numpy as np
from PIL import Image
from scipy import ndimage

SIZES = np.arange(5, 45, 0.1)  # block sizes to try, in pixels
SHADES = 64  # shades the raw figure is read in
ALIKE = 28  # RGB distance at which two shades mostly stop counting as the same
LIKE = 12  # most two pixels of one drawn color differ on a channel
EMPTY = (255, 0, 255)
LOST = 120.0  # most one lost cell can cost, as a color distance
EVEN = 0.1  # cost of drawing a line of the sprite away from its even place
FACE = 5.0  # how much more a cell of the face counts when lines go
SAMPLED = 100_000  # about how many pixels choose the colors of a large group's picture
RARITY = 0.3  # 0 is a plain majority vote; higher keeps more small marks, and more noise
PULL = 1.0  # cost of a bent line far from its straight place, which is what makes it leave only for a real edge
BESIDE = 3.0  # cost of a bent line far from where it runs through the next blocks
SPACED = 1.5  # cost of bent lines closer together or further apart than the straight ones
DARK = 90  # brightest a pupil may be, 0 to 255


class Sprite(NamedTuple):
    cells: np.ndarray  # rows, columns, RGBA
    middle: float  # the centre line in columns: whole on a cell boundary, .5 inside a cell


class Eyes(NamedTuple):
    top: int
    height: int
    gap: float  # columns between the centre line and the inner side of a pupil
    width: int


def edges(rgb, mask, axis, weight=1.0):
    """How strongly the color changes from each pixel line to the next."""
    figure = np.where(mask[..., None], rgb, EMPTY).astype(float)
    change = np.abs(np.diff(figure, axis=axis)).max(axis=2)
    return (np.where(change > 18, np.minimum(change, 90), 0) * weight).sum(axis=1 - axis)


def regular(line, size):
    """0 to 1: how well edges repeat at this size, over stretches of 8 blocks so drift hardly counts."""
    wave = np.cumsum(np.append(0, line * np.exp(2j * np.pi * np.arange(len(line)) / size)))
    total, span = np.cumsum(np.append(0, line)), min(int(8 * size), len(line))
    starts = np.arange(0, len(line) - span + 1, max(1, span // 32))
    return np.abs(wave[starts + span] - wave[starts]).sum() / max((total[starts + span] - total[starts]).sum(), 1)


def block_size(rgb, mask, sizes=SIZES):
    """The largest size that fits nearly as well as the best: half the true size always fits too."""
    lines = [edges(rgb, mask, axis) for axis in (0, 1)]
    score = np.array([sum(regular(line, size) for line in lines) for size in sizes])
    peaks = np.flatnonzero((score[1:-1] > score[:-2]) & (score[1:-1] >= score[2:])) + 1
    return sizes[max(i for i in peaks if score[i] >= 0.75 * score[peaks].max())]


def mirror_line(rgb, mask):
    """The pixel column, in halves, about which the picture mirrors best."""
    figure = np.where(mask[..., None], rgb, EMPTY).astype(float)[::2]
    wide, best = mask.shape[1], (np.inf, 0)
    for twice in range(int(0.8 * wide), int(1.2 * wide) + 1):
        left, right = max(0, twice - wide), min(wide, twice)
        part = figure[:, left:right]
        differs = np.minimum(np.abs(part - part[:, ::-1]).max(axis=2), LOST).sum()
        alone = mask[::2, :left].sum() + mask[::2, right:].sum()
        best = min(best, (differs + LOST * alone, twice))
    return best[1] / 2


def skin_like(rgb):
    """Red over green over blue, and neither grey nor as strong as red cloth."""
    red, green, blue = np.moveaxis(rgb.astype(float), -1, 0)
    return (red > 70) & (red >= green) & (green >= blue - 12) & (red - blue > 0.2 * red) & (green > 0.36 * red)


def find_eyes(rgb, mask, middle, size):
    """The best pair of pupils about the centre line, or a little beside it when the head is."""
    tries = [middle + side * size for side in (0, -0.2, 0.2, -0.4, 0.4)]
    found = [pair for pair in (mirrored_pair(rgb, mask, at, size) for at in tries) if pair]
    return max(found)[1] if found else None


def mirrored_pair(rgb, mask, middle, size):
    """Two dark blocks mirrored about a line, with a score, in pixels: top, bottom, inner, outer.

    inner and outer are distances from the line. Read from the raw figure, so the grid can
    be laid along their sides. None when nothing on the face looks like a pair of pupils.
    """
    tall, wide = mask.shape
    light = np.where(mask, rgb.max(axis=2).astype(float), 0)  # a red lens is light, a pupil in it is not
    reach = int(min(middle, wide - middle))
    centre = int(middle)
    halves = light[:, centre - reach:centre][:, ::-1], light[:, int(np.ceil(middle)):][:, :reach]
    sums = [np.pad(half.cumsum(axis=0).cumsum(axis=1), ((1, 0), (1, 0))) for half in halves]
    step, rim, slack = max(1, int(size / 7)), max(2, int(size / 3)), int(size / 8)
    # A face has skin under the eyes. A neck or a collar has a shirt there.
    skin = np.pad((mask & skin_like(rgb)).cumsum(axis=0).cumsum(axis=1), ((1, 0), (1, 0)))
    tops = np.arange(int(0.22 * tall), int(0.43 * tall), step)[:, None]
    gaps = np.arange(int(1.4 * size), int(0.18 * wide), step)[None]

    def mean(total, top, bottom, inner, outer):
        inner, outer = np.clip(inner, 0, reach), np.clip(outer, 0, reach)
        area = (bottom - top) * np.maximum(outer - inner, 1)
        return (total[bottom, outer] - total[top, outer] - total[bottom, inner] + total[top, inner]) / area

    best = None
    for height in np.arange(0.8, 3.3, 0.2) * size:
        for width in np.arange(0.8, 2.4, 0.2) * size:
            if width > 1.6 * height:  # an eyebrow
                continue
            bottoms, outers = tops + int(height), gaps + int(width)
            score, seen = 0, True
            low, lower = (np.minimum(bottoms + int(down * size), tall) for down in (0.5, 2.5))
            under = [np.clip(int(middle) + side * gaps, 0, wide) for side in (-1, 1)]
            face = skin[lower, under[1]] - skin[low, under[1]] - skin[lower, under[0]] + skin[low, under[0]]
            face = face / np.maximum((lower - low) * (under[1] - under[0]), 1)
            for total in sums:
                pupil = mean(total, tops, bottoms, gaps, outers)
                beside = [mean(total, tops, bottoms, gaps - rim, gaps - slack),
                          mean(total, tops, bottoms, outers + slack, outers + rim)]
                ends = [mean(total, tops - rim, tops, gaps, outers),
                        mean(total, bottoms, bottoms + rim, gaps, outers)]
                # Just inside each side must be dark too, or the box is larger than the pupil.
                darkest = np.max([pupil,
                                  mean(total, tops, bottoms, gaps + slack, gaps + rim),
                                  mean(total, tops, bottoms, outers - rim, outers - slack),
                                  mean(total, tops, tops + rim, gaps, outers),
                                  mean(total, bottoms - rim, bottoms, gaps, outers)], axis=0)
                beside, ends = ([np.minimum(at - darkest, 60) for at in sides] for sides in (beside, ends))
                seen = seen & (darkest < 125) & (np.min(beside, axis=0) > 8)
                score = score + sum(beside) + sum(ends) / 2
            score = np.where(seen, score, 0) * np.clip(face, 0.1, 0.6) * (1 if height > 1.3 * size else 0.7)
            i = np.unravel_index(score.argmax(), score.shape)
            if score[i] > 0 and (best is None or score[i] > best[0]):
                best = score[i], (tops[i[0], 0], bottoms[i[0], 0], gaps[0, i[1]], outers[0, i[1]])
    return best and (best[0], tuple(int(v) for v in best[1]))


def place_lines(line, size, starts, through=()):
    """Grid lines from one of the starts to the far end, on strong edges about one size apart.

    Those in through are lines whatever the edges say.
    """
    n = len(line)
    edge = ndimage.gaussian_filter1d(line, max(0.8, size * 0.04))
    edge = np.append(np.append(0, np.minimum(edge / max(np.percentile(edge, 95), 1), 1.5)), 0)
    for at in through:  # lines that have to be there: the sides of the pupils
        nearby = np.arange(max(0, at - int(size / 6)), min(n, at + int(size / 6)) + 1)
        edge[nearby[edge[nearby].argmax()]] += 2
    steps = np.arange(int(np.ceil(0.65 * size)), int(1.5 * size) + 1)
    uneven = 1.2 * (4 * (steps - size) / size) ** 2
    score, back = np.full(n + 1, -np.inf), np.full(n + 1, -1)
    score[list(starts)] = 0
    for at in range(steps[0], n + 1):
        near = steps <= at
        reached = score[at - steps[near]] - uneven[near]
        i = reached.argmax()
        if reached[i] + edge[at] - 0.35 > score[at]:  # 0.35: a line on no edge costs more than it earns
            score[at], back[at] = reached[i] + edge[at] - 0.35, at - steps[near][i]
    first_end = max(0, n - int(0.45 * size))
    at = first_end + int(score[first_end:].argmax())
    lines, total = [at], score[at]
    while back[at] >= 0:
        at = back[at]
        lines.append(at)
    return np.array(lines[::-1]), total / len(lines)


def mirrored_columns(rgb, mask, size, middle, pupils, rows):
    """Column lines for both halves at once, and the eyes in cells."""
    tall, wide = mask.shape
    reach = int(np.ceil(max(middle, wide - middle)))
    outward = np.zeros(reach + 1)
    face = 1 + 3 * (np.abs(np.arange(tall)[:, None] / tall - 0.4) < 0.12)
    for x, strength in enumerate(edges(rgb, mask, 1, face), 1):
        outward[int(abs(x - middle))] += strength
    outward = outward[1:]
    sides = pupils[2:] if pupils else ()
    on_line = place_lines(outward, size, [0], sides)
    in_cell = place_lines(outward, size, range(int(0.38 * size), int(0.62 * size) + 1), sides)
    columns, inside = (on_line[0][1:], False) if on_line[1] >= in_cell[1] else (in_cell[0], True)
    eyes = None
    if pupils:
        top, bottom = (int(np.abs(rows - at).argmin()) for at in pupils[:2])
        inner, outer = (int(np.abs(columns - at).argmin()) for at in sides)
        eyes = Eyes(top, max(1, bottom - top), inner + (0.5 if inside else 1), max(1, outer - inner))
    columns = np.concatenate([middle - columns[::-1], [] if inside else [middle], middle + columns])
    return columns, eyes


def snap(rgb, mask, read=None):
    """The figure at one cell per drawn block, and its eyes. rgb and mask are cut to the figure.

    read colors the blocks between the lines: read_blocks, unless own_colors is given.
    """
    tall, wide = mask.shape
    size = block_size(rgb, mask)
    middle = mirror_line(rgb, mask)
    # On a finely drawn figure an eye is many blocks, so its size follows the figure's.
    pupils = find_eyes(rgb, mask, middle, max(size, tall / 40))
    # The face decides more than sleeves and hems.
    near_middle = 1 + 2 * (np.abs(np.arange(wide) - middle) < 0.25 * wide)
    down = edges(rgb, mask, 0, near_middle)
    for _ in range(2):
        rows, _score = place_lines(down, size, range(int(0.45 * size) + 1), pupils[:2] if pupils else ())
        size = (size + np.median(np.diff(rows))) / 2

    columns, eyes = mirrored_columns(rgb, mask, size, middle, pupils, rows)
    middle = (len(columns) - 1) / 2
    cells = (read or read_blocks)(rgb, mask, rows, columns)
    return Sprite(even_eyes(cells, middle, eyes) if eyes else cells, middle), eyes


def free_lines(rgb, mask, sizes=SIZES):
    """The row and column lines of a pose that isn't mirrored. sizes are those a block may have."""
    size, lines = block_size(rgb, mask, sizes), []
    for axis in (0, 1):
        line, step = edges(rgb, mask, axis), size
        for _ in range(2):
            placed, _score = place_lines(line, step, range(int(0.45 * step) + 1))
            step = (step + np.median(np.diff(placed))) / 2
        lines.append(placed)
    return lines


def bend(rgb, mask, rows, columns, quick=False):
    """The straight lines moved by up to half a block, onto the edges the model drew.

    Models draw a chin or an eye off the lines of the rest of the figure. So each row line gets a place
    for every column of blocks, and each column line one for every row: two arrays of (block, line). With quick every other
    block is placed at once, and not one after the other, which can end in another place.
    """
    figure = np.where(mask[..., None], rgb, EMPTY).astype(float)
    bent = []
    for axis, own, across in ((0, rows, columns), (1, columns, rows)):
        change = np.abs(np.diff(figure, axis=axis)).max(axis=2)
        change = np.where(change > 18, np.minimum(change, 90), 0) / 90
        strength = np.zeros(mask.shape)
        strength[(np.s_[1:],) if axis == 0 else np.s_[:, 1:]] = change
        strength = 2 * ndimage.gaussian_filter1d(strength, 0.8, axis=axis)
        bent.append(bent_lines(strength if axis == 0 else strength.T, np.round(own).astype(int), np.round(across).astype(int), quick=quick))
    return bent


def bent_lines(strength, own, across, passes=5, quick=False):
    """The place of each line in own for each block between the lines across. strength is that of the edge at each pixel. quick is as in bend."""
    size, count = np.median(np.diff(own)), len(own)
    half = round(size / 2)
    moves = np.arange(-half, half + 1)
    padded = np.pad(strength, ((half, half + 2), (0, 0)))
    bands = [padded[:, max(0, a):max(1, a + 1, b)].mean(axis=1) for a, b in zip(across[:-1], across[1:])]
    # The gain of each move of each line of each band, without its neighbours.
    alone = np.array([band[(own[:, None] + moves + half).clip(0, len(band) - 1)] for band in bands]) - PULL * (moves / size) ** 2
    gaps = (np.diff(own)[:, None, None] + moves[:, None] - moves) / size  # line, its move, the move of the one before
    uneven = SPACED * (gaps - 1) ** 2 + 1000 * (gaps < 0.45)

    def best(gains):
        """For each of these bands the moves of its lines, first to last, that gain the most together."""
        each = np.arange(len(gains))
        total, back = gains[:, 0], np.zeros((count, len(gains), len(moves)), int)
        for i in range(1, count):
            reached = total[:, None] - uneven[i - 1]
            back[i] = reached.argmax(axis=2)
            total = reached.max(axis=2) + gains[:, i]
        at, found = total.argmax(axis=1), np.zeros((len(gains), count), int)
        for i in range(count - 1, -1, -1):
            found[:, i], at = moves[at], back[i, each, at]
        return found

    placed, bands, last = best(alone), np.arange(len(alone)), len(alone) - 1
    turns = [part for part in (bands[::2], bands[1::2]) if len(part)] if quick else bands[:, None]
    for _ in range(passes - 1):  # each band again, now that the ones beside it have a place
        for turn in turns:
            before, after = np.minimum(np.abs(turn - 1), last), np.where(turn < last, turn + 1, turn - 1)  # an end has the same one twice
            near = (placed[before] + placed[after]) / 2
            placed[turn] = best(alone[turn] - BESIDE * ((moves - near[..., None]) / size) ** 2)
    return own + placed


def per_block(rows, columns):
    """The lines as bend gives them. Straight ones run through every block at the same place."""
    rows, columns = np.asarray(rows), np.asarray(columns)
    if rows.ndim == 2:
        return rows, columns
    return np.tile(rows, (len(columns) - 1, 1)), np.tile(columns, (len(rows) - 1, 1))


def snap_freely(rgb, mask):
    """The figure at one cell per drawn block, for a pose that isn't mirrored."""
    return read_blocks(rgb, mask, *free_lines(rgb, mask), rarity=RARITY)


def centre(low, high, rim=0.2):
    """The middle 60% of a block: its rim is blended with its neighbours."""
    return slice(max(0, int(low + rim * (high - low))), max(0, int(np.ceil(high - rim * (high - low)))))


def own_colors(rgb, mask, rows, columns, rim=0.2, enough=None):
    """The model's own color of each block between these lines, clear where the figure covers half of it or less.

    That is the mean of the largest group of like pixels in the middle of the block, so a fine
    mark or a blended rim doesn't tint it. The lines may be bent. With enough, only about that many pixels of a block are read:
    quicker on large blocks, but another group can then be the largest.
    """
    rows, columns = per_block(rows, columns)
    cells = np.zeros((len(columns), len(rows), 4), np.uint8)
    for r, c in np.ndindex(cells.shape[:2]):
        block = centre(*rows[c, r:r + 2], rim), centre(*columns[r, c:c + 2], rim)
        drawn = rgb[block][mask[block]].astype(int)
        if len(drawn) > mask[block].size / 2:
            if enough:
                drawn = drawn[::1 + len(drawn) // enough]
            if (drawn.max(axis=0) - drawn.min(axis=0)).max() > LIKE:  # most blocks are of one color
                like = np.abs(drawn[:, None] - drawn[None]).max(axis=2) <= LIKE
                drawn = drawn[like[like.sum(axis=1).argmax()]]
            cells[r, c] = (*np.round(drawn.mean(axis=0)), 255)
    return cells


def face_weight(solid):
    """How much each cell of a trainer counts: more where a face can be."""
    tall, wide = solid.shape
    middle = np.flatnonzero(solid[:int(0.2 * tall)].any(axis=0)).mean()
    y, x = np.arange(tall)[:, None] / tall, np.abs(np.arange(wide) - middle) / tall
    return np.where((y > 0.1) & (y < 0.36) & (x < 0.14), FACE, 1.0)


def in_shades(pixels, shades, quick=False):
    """At most this many colors that stand for these pixels, and which of them each pixel is.

    Pillow compares each pixel with each color. With quick a part of the pixels chooses the colors, and pixels that share the
    first 6 bits of each channel get the same one: a twentieth of the time on a picture of 2 megapixels, but now and then another shade.
    """
    read = Image.fromarray(pixels[::1 + len(pixels) // SAMPLED if quick else 1][None]).quantize(shades, method=Image.Quantize.MEDIANCUT, kmeans=2,
                                                                             dither=Image.Dither.NONE)
    palette = np.array(read.getpalette()).reshape(-1, 3)
    if not quick:
        return palette, np.asarray(read)[0]
    red, green, blue = (pixels >> 2).astype(np.int32).T
    codes, nearest = red << 12 | green << 6 | blue, np.zeros(1 << 18, int)
    found = np.flatnonzero(np.bincount(codes))
    middles = np.stack([found >> 12, found >> 6 & 63, found & 63], axis=1) * 4 + 1.5
    nearest[found] = ((palette ** 2).sum(axis=1) - 2 * middles @ palette.T.astype(float)).argmin(axis=1)  # the distance, less what all share
    return palette, nearest[codes]


def block_votes(shade, count, rows, columns, rim=0.2):
    """How many pixels of each of count shades every block has, and how many pixels that block is. A shade of count or more is no figure.

    A block is read without its rim, which is blended with its neighbours. The lines may be bent.
    """
    rows, columns = per_block(rows, columns)
    sides = []
    for low, high, most in ((rows[:, :-1].T, rows[:, 1:].T, shade.shape[0]), (columns[:, :-1], columns[:, 1:], shade.shape[1])):
        start = np.maximum(0, (low + rim * (high - low)).astype(int))  # as in centre()
        sides.append((start, np.maximum(np.minimum(most, np.maximum(0, np.ceil(high - rim * (high - low)).astype(int))) - start, 0)))
    (top, tall), (left, wide) = sides
    cell, seen = np.arange(top.size).reshape(top.shape), []
    for y, x in np.ndindex(tall.max(), wide.max()):
        inside = (y < tall) & (x < wide)
        found = shade[top[inside] + y, left[inside] + x]
        seen.append((cell[inside] * count + found)[found < count])
    votes = np.bincount(np.concatenate(seen or [np.zeros(0, int)]), minlength=top.size * count)
    return votes.reshape(*top.shape, count).astype(float), tall * wide


def read_blocks(rgb, mask, rows, columns, rarity=0.0, shades=SHADES, faces=None, quick=False):
    """One color per block between these lines, clear where the figure covers less than half of it.

    The lines may be bent. An iris or a moustache drawn finer than the blocks covers less of one than the skin around it. In a
    trainer's face, rarity above 0 weighs each shade's votes against how common it is in the blocks nearby. faces says where
    faces are on the cells as first read, for a figure with others than a trainer's. quick is as in in_shades.
    """
    palette, found = in_shades(rgb[mask], shades, quick)
    shade = np.full(mask.shape, len(palette))
    shade[mask] = found
    alike = np.exp(-((palette[:, None] - palette[None]) ** 2).sum(axis=2) / ALIKE ** 2)
    votes, pixels = block_votes(shade, len(palette), rows, columns)
    shape, solid = pixels.shape, votes.sum(axis=2) > pixels / 2

    def summed(counts):
        """The votes of each shade with those of the shades like it."""
        # One large product is far quicker than one for each row, but can differ in the last bit.
        return (counts.reshape(-1, len(palette)) @ alike).reshape(counts.shape) if quick else counts @ alike

    score = summed(votes) * (votes > 0)

    def picked():
        cells = np.zeros((*shape, 4), np.uint8)
        cells[solid] = np.append(palette, np.full((len(palette), 1), 255), axis=1)[score[solid].argmax(axis=1)]
        return cells

    if rarity:
        nearby = ndimage.uniform_filter(votes, (5, 5, 1), mode="constant")
        share = summed(nearby) / np.maximum(nearby.sum(axis=2, keepdims=True), 1e-9)
        face = faces(picked()) if faces else face_weight(solid) > 1
        score = np.where(face[..., None], score / np.maximum(share, 0.02) ** rarity, score)
    return picked()


def lost(lines, weight=1.0):
    """What is lost where one line stands for another, for each pair. weight is per cell of a line."""
    clear = lines[..., 3] == 0
    color = lines[..., :3].astype(float)
    out = np.zeros((len(lines), len(lines)))
    for i in range(len(lines)):  # not all pairs in one array: a finely drawn figure needs gigabytes for that
        apart = np.minimum(np.sqrt(((color[i] - color) ** 2).sum(axis=2)), LOST)
        apart = np.where(clear[i] != clear, LOST, np.where(clear[i] & clear, 0, apart))
        out[i] = (apart * weight).sum(axis=1) / LOST
    return out


def group(apart, count, keep_whole=(), beside=False):
    """Split the lines into count runs, one line kept per run, and lose as little as possible.

    keep_whole lists (start, stop, runs): no run crosses its ends, and it gets exactly that many runs.
    With beside, the runs next to it keep the line that touches it.
    """
    n = len(apart)
    ratio, longest = n / count, int(np.ceil(n / count)) + 1
    ends = np.ones(n + 1, bool)
    walls = {0, n}
    for start, stop, runs in keep_whole:
        inside = np.round(np.linspace(start, stop, runs + 1)).astype(int)
        ends[start:stop] = False
        ends[inside] = True
        walls |= set(inside.tolist())
    before, after = {start for start, _, _ in keep_whole}, {stop for _, stop, _ in keep_whole}
    score, back = np.full((count + 1, n + 1), np.inf), np.zeros((count + 1, n + 1, 2), int)
    score[0, 0] = 0
    even = EVEN * apart.mean() * n
    for run in range(1, count + 1):
        for stop in range(run, n + 1):
            if not ends[stop]:
                continue
            for start in range(max(0, stop - longest), stop):
                if score[run - 1, start] == np.inf or any(start < wall < stop for wall in walls):
                    continue
                among = apart[start:stop, start:stop].sum(axis=1)
                if beside:
                    at_wall = [start] * (start in after) + [stop - 1] * (stop in before)
                    if at_wall:
                        among = np.where(np.isin(np.arange(start, stop), at_wall), among, np.inf)
                cost = score[run - 1, start] + among.min() + even * (stop - run * ratio) ** 2
                if cost < score[run, stop]:
                    score[run, stop], back[run, stop] = cost, (start, start + among.argmin())
    if score[count, n] == np.inf:
        return None
    kept, stop = [], n
    for run in range(count, 0, -1):
        stop, keep = back[run, stop]
        kept.append(keep)
    return np.array(kept[::-1])


def even_eyes(cells, middle, eyes):
    """Both pupils the same: the darker of each mirrored pair of cells, and no dark cell beside only one."""
    cells = cells.copy()
    for y in range(eyes.top, eyes.top + eyes.height):
        for out in range(-1, eyes.width + 1):
            right = int(middle + eyes.gap) + out
            pair = [int(2 * middle) - 1 - right, right]
            light = cells[y, pair, :3].max(axis=1)
            if 0 <= out < eyes.width:
                cells[y, pair] = cells[y, pair[light.argmin()]]
            elif light.min() < DARK <= light.max():
                cells[y, pair] = cells[y, pair[light.argmax()]]
    return cells


def spread(count, n):
    """Which of n lines to show count times or more, evenly, the same from both ends."""
    return ((np.arange(count) + 0.5) * n / count).astype(int)


def resize(sprite, eyes, chin, head, body, wide):
    """The sprite with head and body at the given rows and about wide columns, in mirrored pairs.

    A centre line inside a column becomes one between two, as on the references: that column counts
    for both halves. Returns the new eyes and chin too.
    """
    cells, inside = sprite.cells, sprite.middle % 1
    below = eyes.top + eyes.height
    # The eyes keep 1 or 2 rows, and under them the references have 2 or 3 rows of face.
    under = int(np.clip(round((chin - below) * head / chin), 2, 3))
    face = [(eyes.top, below, min(eyes.height, 2)), (below, chin, under)]
    as_drawn = (head, body) == (chin, len(cells) - chin)  # in range already
    if as_drawn:
        face = []
    rows = np.concatenate([lines(cells[:chin], head, face), chin + lines(cells[chin:], body)])
    cells = cells[rows]

    half, start, half_wide = int(np.ceil(sprite.middle)), int(eyes.gap + inside), round(wide / 2)
    outward = np.concatenate([cells[:, :half][:, ::-1], cells[:, -half:]])  # both halves, inner column first
    face = [(0, start, max(2, round(start * half_wide / half))), (start, start + eyes.width, min(eyes.width, 2))]
    if as_drawn and half_wide == half:
        face = []
    columns = lines(outward.transpose(1, 0, 2), half_wide, face, beside=True)
    left, right = np.split(outward[:, columns], 2)
    cells = np.concatenate([left[:, ::-1], right], axis=1)
    tall = np.flatnonzero((rows >= eyes.top) & (rows < below))
    across = np.flatnonzero((columns >= start) & (columns < start + eyes.width))
    return Sprite(cells, half_wide), Eyes(int(tall[0]), len(tall), int(across[0]), len(across)), head


def lines(cells, count, keep_whole=(), beside=False):
    """Which rows to keep, or to repeat, for count rows. keep_whole is as in group."""
    if count < len(cells):
        kept = group(lost(cells), count, keep_whole, beside)
        if kept is not None:
            return kept
    # Some part grows, so each part between the ends in keep_whole gets its rows on its own.
    parts, at = [], 0
    for start, stop, runs in keep_whole:
        parts += [(at, start, None), (start, stop, runs)]
        at = stop
    parts = [part for part in [*parts, (at, len(cells), None)] if part[1] > part[0]]
    spare = count - sum(runs or 0 for *_, runs in parts)
    if count < len(cells) and spare < len(parts) - len(keep_whole):  # too few to hold the parts
        return group(lost(cells), count)
    free = sum(stop - start for start, stop, runs in parts if runs is None)
    kept = []
    for start, stop, runs in parts:
        if runs is None:
            runs = round(spare * (stop - start) / free)
            spare, free = spare - runs, free - (stop - start)
        few = runs < stop - start
        kept.append(start + (group(lost(cells[start:stop]), runs) if few else spread(runs, stop - start)))
    return np.concatenate(kept)


def reduce(sprite, rows, wide):
    """A sprite whose face was not found, at the given rows and about wide columns, in mirrored pairs."""
    cells = sprite.cells[lines(sprite.cells, rows)]
    half, half_wide = int(np.ceil(sprite.middle)), round(wide / 2)
    outward = np.concatenate([cells[:, :half][:, ::-1], cells[:, -half:]])
    left, right = np.split(outward[:, lines(outward.transpose(1, 0, 2), half_wide)], 2)
    return Sprite(np.concatenate([left[:, ::-1], right], axis=1), half_wide)


def fit(cells, rows, columns, whole=None, weight=None):
    """The cells at this many rows and columns, and which rows and columns they are. Lines go, or are repeated, where it shows least.

    The face counts most: eyes and glasses are a few cells, and a sleeve is many. With whole, the rows and
    columns of a face, none of those go. weight is what each cell counts, when the face isn't where a trainer's is.
    """
    weight = face_weight(cells[..., 3] > 0) if weight is None else weight
    face = whole or (None, None)
    down = choose(lost(cells, weight), rows, face[0])
    cells, weight = cells[down], weight[down]
    across = choose(lost(cells.transpose(1, 0, 2), weight.T), columns, face[1])
    return cells[:, across], down, across


def choose(apart, count, whole=None):
    """Which lines to keep for count lines, or to repeat: one in each even stretch, most like the next.

    With whole, a slice or a list, all of its lines stay as long as the others are enough to lose.
    """
    n = len(apart)
    if whole is not None and count < n:
        others = np.setdiff1d(np.arange(1, n - 1), np.arange(n)[whole])  # the first and the last hold the outline
        if n - count <= len(others):
            after = np.diagonal(apart, 1)
            return np.delete(np.arange(n), [part[after[part].argmin()] for part in np.array_split(others, n - count)])
    if count <= n:
        return np.arange(n) if count == n else group(apart, count)
    if count > 2 * n:  # more repeats than lines
        return spread(count, n)
    alone = np.minimum(np.append(np.inf, np.diagonal(apart, 1)), np.append(np.diagonal(apart, 1), np.inf))
    stretches = np.array_split(np.arange(n), count - n)
    return np.sort(np.append(np.arange(n), [part[alone[part].argmin()] for part in stretches]))
