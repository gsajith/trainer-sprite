"""Find the chin of an overworld figure, and repair its face, body and outline.

  find_chin(sprite, eyes)          first row below the face
  look(sprite, eyes, chin)         what the model drew on the face, read before the figure is reduced
  repair(sprite, eyes, chin, face) even pupils, glasses, mouth, mirrored body, dark outline

It repairs what the model drew: the eyes keep their height and the mouth its row where they can.
The layout comes from the reference sprites, measured in issues #36 and #42.
"""
from typing import NamedTuple

import numpy as np
from scipy import ndimage

from snap import DARK, Sprite, skin_like

SHADE = 0.74  # the second skin shade of the references, against the first
CARRIED = 4  # cells a one-sided patch needs to count as drawn on purpose, such as a bag


class Face(NamedTuple):
    skin: np.ndarray
    mouth: int  # rows of the mouth above the chin: 1 is the lowest row of the face
    moustache: bool
    lens: np.ndarray | None  # colors of the glasses, None without them
    frame: np.ndarray | None


def is_skin(cells, skin):
    """Cells in the skin's color or a lighter or darker shade of it."""
    color = cells[..., :3].astype(float)
    shade = np.clip(color @ skin / (skin @ skin), 0.62, 1.2)
    return (cells[..., 3] > 0) & (np.linalg.norm(color - shade[..., None] * skin, axis=-1) < 30)


def across(sprite):
    """Distance of each column's middle from the centre line."""
    return np.abs(np.arange(sprite.cells.shape[1]) + 0.5 - sprite.middle)


def skin_color(sprite, eyes, share=0.5):
    """The skin color between and under the eyes, None without skin. share picks a darker or lighter shade."""
    cells, tall = sprite.cells, len(sprite.cells)
    zone = np.zeros(cells.shape[:2], bool)
    zone[eyes.top:eyes.top + eyes.height + int(max(1, tall / 40) * 2.5) + 1] = across(sprite) < eyes.gap
    zone &= (cells[..., 3] > 0) & skin_like(cells[..., :3])
    if zone.sum() < 2:
        return None
    found = cells[zone][:, :3].astype(float)
    return found[np.argsort(found.sum(axis=1))[int(share * len(found))]]


def find_chin(sprite, eyes):
    """First row below the face: where the skin under the pupils ends. The neck is narrower than that."""
    skin = eyes and skin_color(sprite, eyes)
    if skin is None:
        return None
    tall, below, unit = len(sprite.cells), eyes.top + eyes.height, max(1, len(sprite.cells) / 40)
    side, wide = across(sprite), eyes.gap + eyes.width
    # Beside the mouth, so a mouth or a moustache is no end.
    share = is_skin(sprite.cells, skin)[:, (side > 0.55 * wide) & (side < wide)].mean(axis=1)
    last = None
    for row in range(below, min(tall, below + int(0.25 * tall))):
        if share[row] >= 0.5:
            last = row
        elif last is None:
            if row > below + 4 * unit:
                break
        # Glasses may interrupt the skin close under the eyes. Further down a gap is the chin, and
        # skin color after it can be a brown stripe on a shirt.
        elif row - below >= 2.5 * unit or row - last >= round(1.6 * unit):
            break
    return last and last + 1


def look(sprite, eyes, chin):
    cells, side = sprite.cells, across(sprite)
    skin, below = skin_color(sprite, eyes, 0.7), eyes.top + eyes.height
    drawn = ~is_skin(cells, skin) & (cells[..., 3] > 0)
    pupil = (side > eyes.gap) & (side < eyes.gap + eyes.width)
    lens = frame = None
    if any(drawn[row, pupil].all() for row in range(below, min(below + 2, chin))):  # a rim under both pupils
        # The lens is what the pupil sits in, other than an eye white. Clear glasses show skin.
        near = np.zeros_like(drawn)
        near[eyes.top:below] = (side > eyes.gap - 2) & (side < eyes.gap + eyes.width + 2) & ~pupil
        glass = cells[near & drawn][:, :3].astype(float)
        glass = glass[(glass.max(axis=1) > 60) & (glass.min(axis=1) < 150)]
        lens = np.median(glass, axis=0) if len(glass) else skin
        rim = cells[below:below + 2, pupil][drawn[below:below + 2, pupil]][:, :3].astype(float)
        other = rim[np.linalg.norm(rim - lens, axis=1) > 60]  # the rim, not more lens
        frame = other[other.max(axis=1).argmax()] if len(other) else rim[rim.max(axis=1).argmin()]
    # The mouth: the lowest row with something darker than the skin in the middle, under any glasses.
    middle = side < 1.1
    dark = drawn & (cells[..., :3].max(axis=2) < 0.8 * skin.max())
    rows = [row for row in range(below + (2 if lens is not None else 1), chin) if dark[row, middle].any()]
    mouth = chin - rows[-1] if rows else 1
    moustache = bool(rows) and cells[rows[0]:rows[-1] + 1, middle, :3].max(axis=2).min() < DARK / 2
    return Face(skin, mouth, moustache, lens, frame)


def repair(sprite, eyes, chin, face):
    cells, middle = sprite.cells.copy(), int(sprite.middle)
    below, inner, outer = eyes.top + eyes.height, int(eyes.gap), int(eyes.gap) + eyes.width

    def paint(row, start, stop, color):
        """The same columns on both halves, counted from the centre line."""
        for x in range(start, stop):
            cells[row, [middle - 1 - x, middle + x]] = *np.clip(np.round(color), 0, 255).astype(int), 255

    def clear(row, reach):
        """Skin where something else is drawn."""
        for x in range(reach):
            pair = cells[row, [middle - 1 - x, middle + x]]
            if not is_skin(pair, face.skin).all():
                paint(row, x, x + 1, face.skin)

    pupils = cells[eyes.top:below, middle + inner:middle + outer, :3]
    pupil = pupils.reshape(-1, 3)[pupils.max(axis=2).argmin()].astype(float)
    pupil *= min(1, 0.6 * DARK / max(pupil.max(), 1))
    if face.lens is not None:
        # A frame over the eyes and lens on both sides of each pupil. A full rim leaves no room for the
        # pupil at this size and runs into it; the references leave the lower half off too.
        lens = face.lens * max(1, 150 / face.lens.max())
        paint(eyes.top - 1, 0, outer + 1, face.frame)
        for row in range(eyes.top, below):
            clear(row, inner)
            paint(row, inner - 1, outer + 1, lens)
    for row in range(eyes.top, below):
        paint(row, inner, outer, pupil)
    for row in range(below, chin):
        clear(row, outer if row < chin - 1 else inner)
    mouth = chin - min(face.mouth, 2)
    if mouth <= below:  # touching the eyes
        mouth = chin - 1
    paint(mouth, 0, 2 if face.moustache else 1, face.skin * (0.25 if face.moustache else SHADE * 0.8))
    cells = mirror_body(cells, middle, chin)
    return Sprite(outline(cells, face.skin), sprite.middle)


def mirror_body(cells, middle, chin):
    """Small differences between the halves go. A larger patch on one side was drawn on purpose."""
    left, right = cells[chin:, :middle][:, ::-1], cells[chin:, middle:]
    differs = (left != right).any(axis=2)
    patches, count = ndimage.label(np.abs(left.astype(int) - right).max(axis=2) > 60)
    size = ndimage.sum(patches > 0, patches, range(count + 1))
    small = differs & (size[patches] < CARRIED)
    right = np.where(small[..., None], left, right)
    return np.concatenate([cells[:chin], np.concatenate([left[:, ::-1], right], axis=1)])


def outline(cells, skin):
    """Edge pixels as dark as the references': black like the rest of the outline, or dark skin."""
    figure = np.pad(cells[..., 3] > 0, 1)
    edge = (figure & ~ndimage.binary_erosion(figure))[1:-1, 1:-1]
    light = cells[..., :3].mean(axis=2)
    dark = edge & (light < DARK / 2)
    ink = np.median(cells[dark][:, :3], axis=0) if dark.any() else np.array([20, 20, 20])
    hands = is_skin(cells, skin)
    cells = cells.copy()
    for y, x in np.argwhere(edge & (light >= DARK * 0.9)):
        cells[y, x, :3] = cells[y, x, :3] * (DARK * 0.8 / light[y, x]) if hands[y, x] else ink
    return cells
