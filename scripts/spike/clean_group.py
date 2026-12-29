"""Turn a raw picture of several people into one clean sprite. The cleanup of one person is clean.py, whose steps these are.

  cleaned_group(image, people)   the sprite as the bytes of a PNG, and what was found
  canvas_for(width, height)      the canvas that goes with the shape of the raw picture
  find_faces(cells, most)        where faces are, the surest first

Every separate figure is cleaned on its own and put back where it was drawn, with every block the model drew when they fit.
People who touch are one figure. A face is found by its eyes, wherever it is, because a child on somebody's back has no usual place.
"""
import io
from typing import NamedTuple

import numpy as np
from PIL import Image
from scipy import ndimage

from clean import SPECK, Canvas, NoFigure, crop, fewest_colors, figures, opaque, preset, right_height, style, usable
from shade import face_box, face_skin
from snap import FACE, RARITY, SHADES, bend, fit, free_lines, read_blocks, skin_like

# The largest sprite for each shape of raw picture. The rows of a group that pass are those of one person, or more.
CANVASES = {
    "wide": Canvas(144, 96, 93, (60, 96)),
    "square": Canvas(96, 96, 93, (60, 96)),
    "tall": Canvas(96, 136, 133, (60, 136)),
}
MAX_RATIO_ERROR = 0.1  # more than for one person: drawn blocks aren't quite square, and here they all stay
MOST_PEOPLE = 4
MOST_FIGURES = 2 * MOST_PEOPLE  # what is separate can also be a dog or a bag
MOST_TO_READ = 2  # times the picture, the boxes around all figures together. Rings inside one another took over a minute
COLORS = 16  # per person
ONE_SKIN = 30  # RGB distance within which two people get the same skin color
SURE = 0.45  # a pair of dark marks that scores less is no face
LEAST_SCALE = 0.5  # when everybody has to shrink further than this to keep the faces whole, the faces shrink too
OFF_SIZE = 0.25  # how far the blocks of one figure may be off the size of another's
FINEST = 256 * 256  # cells. A figure with more gets the shades of one person: more would need gigabytes
LEAST_ROWS = 20  # a figure of fewer is no person whose eyes weren't found
# The standard cleanup of one person, without the two steps that move whole materials to other shades. Among several people they
# took one's shorts to another's skin.
SETTINGS = usable(preset("standard", "trainer") | {"ladder": False, "skin": False}, "trainer")


class Face(NamedTuple):
    rows: slice  # from the brows to the chin
    columns: slice
    mouth: slice  # the rows under the eyes
    skin: np.ndarray | None  # its color


class Drawn(NamedTuple):
    cells: np.ndarray  # one per block the model drew
    faces: list[Face]  # the surest first, and more than there are people
    eyes: bool  # whether a face was found by its eyes. A ball or a bag has none
    people: int  # the most this figure can be
    box: tuple[int, int, int, int]  # left, top, right and bottom in the raw picture
    pixels: int  # how many of them it covers there


def canvas_for(width, height):
    """The canvas for a raw picture of this size."""
    return CANVASES["wide" if width > 1.2 * height else "tall" if height > 1.2 * width else "square"]


def find_faces(cells, most):
    """At most this many faces, the surest first."""
    return [face_at(cells, *pair) for pair in eye_pairs(cells, most)]


def eye_pairs(cells, most):
    """What face_at takes, for at most this many faces, the surest first. A face is two dark marks side by side with skin between and below them."""
    tall, wide = cells.shape[:2]
    margin = (2, 8), (2, 16)  # the furthest a face reaches from its first eye
    rgb, solid = np.pad(cells[..., :3].astype(float), (*margin, (0, 0))), np.pad(cells[..., 3] > 0, margin)
    red, green, blue = np.moveaxis(rgb, -1, 0)
    light = np.where(solid, rgb.max(axis=2), 0)
    hue = 60 * (green - blue) / np.maximum(red - blue, 1)
    skin = solid & skin_like(rgb) & (hue > 8) & (hue < 40)
    white = solid & (rgb.min(axis=2) > 150) & (np.ptp(rgb, axis=2) < 60)

    def share(of, down, across, rows, columns):
        """The mean over a box of this size, for each cell the box starts so far from."""
        total = sums[of]
        top, left = margin[0][0] + down, margin[1][0] + across
        at = lambda y, x: total[y:y + tall, x:x + wide]
        return (at(top + rows, left + columns) - at(top, left + columns) - at(top + rows, left) + at(top, left)) / (rows * columns)

    sums = {name: np.pad(part.astype(float).cumsum(0).cumsum(1), ((1, 0), (1, 0)))
            for name, part in (("skin", skin), ("face", skin | white), ("white", white), ("light", np.where(skin, light, 0)))}
    tries = []
    for rows in range(1, 6):
        for columns in range(1, min(3, rows + 1) + 1):
            darkest = ndimage.maximum_filter(light, (rows, columns), origin=(-(rows // 2), -(columns // 2)), mode="constant")
            for apart in range(columns + 2, 11):
                across, rim = apart + columns, int(apart - columns > 3)
                eyes = [darkest[margin[0][0]:, margin[1][0] + x:][:tall, :wide] for x in (0, apart)]
                under = share("skin", rows, 0, 2, across)
                between = share("skin", 0, columns + rim, rows, apart - columns - 2 * rim)
                beside = np.minimum(share("face", 0, -1, rows, 1), share("face", 0, across, rows, 1))
                lit = share("light", rows, 0, 2, across) / np.maximum(under, 0.01)
                contrast = 1 - np.maximum(*eyes) / np.maximum(lit, 1)
                whites = np.minimum(share("white", 0, -1, rows, columns + 2), share("white", 0, apart - 1, rows, columns + 2)) * (columns + 2)
                score = under * between * np.minimum(contrast, 0.7) * (0.6 + 0.4 * beside) * min(rows, 3) ** 0.5 * (1 + 0.4 * np.minimum(whites, 1))
                score *= 1 - 0.4 * np.arange(tall)[:, None] / tall  # an elbow between two dark edges is lower than most heads
                score[(under <= 0.6) | (between <= 0.6) | (contrast <= 0.35) | (beside < 0.3)] = 0
                tries += [(score[y, x], y + rows / 2, x + across / 2, apart, y, x, y + rows) for y, x in np.argwhere(score > SURE)]
    found, close = [], {}  # close holds those found by the square of this many cells they are in, so only those nearby are compared
    side = 13  # 1.3 times the furthest two eyes are apart
    for _, y, x, apart, top, left, bottom in sorted(tries, reverse=True):
        down, across = int(y // side), int(x // side)
        nearby = (other for i in (-1, 0, 1) for j in (-1, 0, 1) for other in close.get((down + i, across + j), ()))
        if any(abs(y - other[0]) < 1.3 * max(apart, other[2]) and abs(x - other[1]) < 1.1 * max(apart, other[2]) for other in nearby):
            continue
        found.append((y, x, apart, top, left, bottom))
        close.setdefault((down, across), []).append(found[-1])
        if len(found) == most:
            break
    return found


def face_at(cells, y, x, apart, top, left, bottom):
    """The face around a pair of eyes, from the brows to the chin."""
    side = 0.5 * apart + x - left + 1
    rows = slice(max(0, round(top - 0.5 * apart - 1)), min(len(cells), round(top + 1.5 * apart + 2)))
    columns = slice(max(0, round(x - side)), min(cells.shape[1], round(x + side)))
    part = cells[rows, columns].reshape(-1, 4)
    colors, counts = np.unique(part[(part[:, 3] > 0) & skin_like(part[:, :3])][:, :3], axis=0, return_counts=True)
    return Face(rows, columns, slice(min(bottom + 1, rows.stop), rows.stop), colors[counts.argmax()].astype(float))


def covered(shape, faces, mouths=False):
    """Which cells are part of a face, or with mouths of its part under the eyes."""
    out = np.zeros(shape, bool)
    for face in faces:
        out[face.mouth if mouths else face.rows, face.columns] = True
    return out


def grid(rgb, mask, size=None):
    """The row and column lines of a figure. One model draws one size of block, so a figure far off size, which is that of
    a larger one, was misread, and gets even lines."""
    try:
        lines = free_lines(rgb, mask)
    except (ValueError, IndexError):  # a plain thing, such as a ball, has no blocks to find, and a stroke too few pixels
        if size is None:
            raise
        lines = None
    if size and (lines is None or max(abs(np.diff(along).mean() / size - 1) for along in lines) > OFF_SIZE):
        lines = [np.linspace(0, along, max(1, round(along / size)) + 1).round().astype(int) for along in mask.shape]
    return lines


def read(rgb, mask, box, lines, people):
    """A figure of at most this many people, at one cell per drawn block, with its faces, or None when it is too thin to fill a block.

    box is where it is in the picture, and lines are from grid().
    """
    top, left = (side.start for side in box)
    # Twice as many as people, because an elbow can look more like a face than a real one does.
    most = 2 * people

    def mouths(cells):
        return covered(cells.shape[:2], find_faces(cells, most), mouths=True)

    rows, columns = lines
    shades = min(256, SHADES * people) if len(rows) * len(columns) <= FINEST else SHADES
    cells = read_blocks(rgb[box], mask[box], *bend(rgb[box], mask[box], rows, columns), rarity=RARITY, shades=shades, faces=mouths)
    # The outermost lines can leave a row or a column with too little of the figure in it.
    used = [np.flatnonzero(cells[..., 3].any(axis=axis)) for axis in (1, 0)]
    if not len(used[0]):
        return None
    (first, last), (start, end) = ((int(lines[on[0]]), int(lines[on[-1] + 1])) for lines, on in zip((rows, columns), used))
    cells = crop(cells)
    faces = find_faces(cells, most)
    eyes = bool(faces)
    if not eyes and len(cells) >= LEAST_ROWS:  # closed eyes or dark glasses: then where one person's face usually is
        down, across = face_box(cells)
        faces = [Face(down, across, down, face_skin(cells))]
    return Drawn(cells, faces, eyes, people, (left + start, top + first, left + end, top + last), int(mask.sum()))


def through(drawn, axis, held):
    """The rows or columns through the surest faces, this many, and how many others there are to lose."""
    count = drawn.cells.shape[axis]
    lines = np.unique(np.concatenate([np.arange(0), *(np.arange(count)[face[axis]] for face in drawn.faces[:held])]))
    return lines, len(np.setdiff1d(np.arange(1, count - 1), lines))  # fit() keeps the first and the last, which hold the outline


def spared(drawn, axis, most):
    """The rows or columns through faces, which all stay when a figure has to come down to this many. The surest faces go first."""
    for held in range(len(drawn.faces), 0, -1):
        lines, others = through(drawn, axis, held)
        # What only may be a face stays when that leaves the rest twice the lines it loses.
        if others >= (drawn.cells.shape[axis] - most) * (2 if held > drawn.people else 1):
            return lines
    return None


def laid_out(drawn, canvas):
    """The rows and columns of each figure, its first column and the rows below it, and the rows and columns of all together.

    That is as drawn, or else everybody at the same smaller scale, but with every row and column that goes through a face when there is room.
    """
    size = np.median([side for at in drawn for side in block(at)])
    foot, start, scale = max(at.box[3] for at in drawn), min(at.box[0] for at in drawn), 1.0
    least = [[at.cells.shape[axis] - through(at, axis, at.people)[1] for axis in (0, 1)] for at in drawn]
    while True:
        if scale < LEAST_SCALE and least:
            least, scale = [], 1.0
        scaled = [[max(1, round(scale * count)) for count in at.cells.shape[:2]] for at in drawn]
        sizes = [[max(pair) for pair in zip(*both)] for both in zip(scaled, least)] if least else scaled
        below = [round((foot - at.box[3]) * scale / size) for at in drawn]
        # Columns more than the scale gives move everybody further right, so the gaps between people stay.
        more = [size_[1] - scaled_[1] for size_, scaled_ in zip(sizes, scaled)]
        before = [round(((at.box[0] + at.box[2]) / 2 - start) * scale / size - columns / 2) +
                  sum(extra for extra, other in zip(more, drawn) if other.box[0] < at.box[0]) for at, (_, columns) in zip(drawn, scaled)]
        before = [at - min(before) for at in before]
        tall = max(under + rows for under, (rows, _) in zip(below, sizes))
        wide = max(at + columns for at, (_, columns) in zip(before, sizes))
        if tall <= canvas.height and wide <= canvas.width:
            return sizes, list(zip(before, below)), (tall, wide)
        scale = min(scale - 0.002, scale * canvas.height / tall, scale * canvas.width / wide)


def block(at):
    """The height and width of a drawn block in raw pixels."""
    left, top, right, bottom = at.box
    return (bottom - top) / len(at.cells), (right - left) / at.cells.shape[1]


def shared_out(drawn, people):
    """The most colors of each figure. One with more cells than the others for its colors has somebody more in it.

    A thing without eyes is nobody, so it gets colors but takes none from the people.
    """
    colors, eyes = np.full(len(drawn), COLORS), np.array([at.eyes for at in drawn])
    cells = np.array([(at.cells[..., 3] > 0).sum() for at in drawn]) * (eyes | ~eyes.any())
    for _ in range(people - np.count_nonzero(cells)):
        colors[np.argmax(cells / colors)] += COLORS
    return colors.tolist()


def cleaned_group(image, people):
    """The sprite of an open picture of this many people as the bytes of a PNG, and what was found. It writes no file."""
    canvas, rgb = canvas_for(*image.size), np.asarray(opaque(image))
    labels, order, _, _ = figures(rgb, people)
    if not len(order):
        raise NoFigure("no figure in the picture")
    order, found = order[:MOST_FIGURES], ndimage.find_objects(labels)
    boxes = [found[number - 1] for number in order]
    if sum(labels[box].size for box in boxes) > MOST_TO_READ * labels.size:
        raise NoFigure("figures inside one another")
    lines, size = [], None
    for number, box in zip(order, boxes):
        lines.append(grid(rgb[box], labels[box] == number, size))
        size = size or np.mean([np.diff(along).mean() for along in lines[0]])
    # The smallest first, because that is where a thing without eyes shows. Whoever isn't in one of the others is in the largest.
    drawn, others = [], len(order) - 1
    for number, box, along in reversed(list(zip(order, boxes, lines))):
        at = read(rgb, labels == number, box, along, max(1, people - others))
        others -= not (at and at.eyes)
        drawn = [at, *drawn] if at else drawn
    if not drawn:
        raise NoFigure("no figure in the picture")
    # Who has eyes is no speck. Anything else is measured against one person: the largest figure can be all those not seen apart.
    one = max(at.pixels for at in drawn) / max(1, people - sum(at.eyes for at in drawn[1:]))
    drawn = [at for at in drawn if at.eyes or at.pixels > SPECK * one]
    sizes, places, (tall, wide) = laid_out(drawn, canvas)

    sprite = np.zeros((canvas.height, canvas.width, 4), np.uint8)
    left, foot = (canvas.width - wide) // 2, max(canvas.feet + 1, tall)
    for at, (rows, columns), (before, below), colors in zip(drawn, sizes, places, shared_out(drawn, people)):
        faces = covered(at.cells.shape[:2], at.faces)
        _, *kept = fit(at.cells, rows, columns, [spared(at, axis, most) for axis, most in enumerate((rows, columns))], np.where(faces, FACE, 1.0))
        cells = style(at.cells, "trainer", skins(at.faces), SETTINGS | {"colors": colors}, np.ix_(*kept), faces)
        put(sprite, cells, foot - below - rows, left + before)
    if len(np.unique(sprite[sprite[..., 3] > 0], axis=0)) > COLORS * people:  # more figures than people, such as a dog
        sprite = fewest_colors(sprite, COLORS * people, greys=SETTINGS["greys"], together=True)
    file, figure = io.BytesIO(), crop(sprite)
    Image.fromarray(sprite).save(file, "PNG")
    lefts, tops, rights, bottoms = zip(*(at.box for at in drawn))
    ratio = figure.shape[1] / len(figure) / ((max(rights) - min(lefts)) / (max(bottoms) - min(tops)))
    return file.getvalue(), {"figure": [figure.shape[1], len(figure)], "right_height": right_height(figure, canvas),
                             "right_ratio": bool(abs(ratio - 1) <= MAX_RATIO_ERROR)}


def skins(faces):
    """The skin colors of these faces, one per row, each once."""
    found = []
    for face in faces:
        if face.skin is not None and all(np.linalg.norm(face.skin - other) > ONE_SKIN for other in found):
            found.append(face.skin)
    return np.array(found).reshape(-1, 3)


def put(sprite, cells, top, left):
    """The figure into the sprite, a column or two aside when it would cover somebody who stands apart."""
    solid, (tall, wide) = cells[..., 3] > 0, cells.shape[:2]

    def hidden(aside):
        return (solid & (sprite[top:top + tall, left + aside:][:, :wide, 3] > 0)).sum()

    aside = min((aside for aside in (0, 1, -1, 2, -2) if 0 <= left + aside <= sprite.shape[1] - wide), key=hidden)
    sprite[top:top + tall, left + aside:left + aside + wide][solid] = cells[solid]
