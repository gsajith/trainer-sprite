"""Cut the reference sheets into sprites and find each one's chin.

A sprite is an RGBA array cropped to its figure, so row 0 is the top of the hair or hat. Ids are
"row.column" of the sprite's cell on its sheet. The chin is the last row of the face, as
../chin.md defines it.
"""
import json, sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

HERE = Path(__file__).parent
sys.path.append(str(HERE.parent))  # for folders.py, which the scripts here import after this file
MARKS = json.loads((HERE / "marks.json").read_text())
CELL = {"trainer": (86, 128), "overworld": (32, 32)}


def load(examples, kind, ids):
    """The named sprites, cut out of the sheet in the examples folder."""
    sheet = Image.open(examples / f"full-sheets/{kind}-sheet.png").convert("RGBA")
    w, h = CELL[kind]
    out = {}
    for name in ids:
        row, col = map(int, name.split("."))
        if kind == "trainer":  # already cut, with each cell's own background removed
            cell = np.array(Image.open(examples / f"trainer-all/t{row:02d}-{col}.png").convert("RGBA"))
        else:
            cell = np.array(sheet.crop((col * w, row * h, (col + 1) * w, (row + 1) * h)))
            cell[(cell == cell[0, 0]).all(axis=-1)] = 0
        out[name] = figure(cell)
    return out


def figure(cell):
    """Crop to the figure. Drops strips of a neighbouring cell's background left at the edge."""
    labels, n = ndimage.label(cell[..., 3] > 0, np.ones((3, 3)))
    sizes = np.bincount(labels.reshape(-1))
    sizes[0] = 0
    h, w = labels.shape
    for i, (rows, cols) in enumerate(ndimage.find_objects(labels), 1):
        at_edge = rows.start == 0 or cols.start == 0 or rows.stop == h or cols.stop == w
        if i != sizes.argmax() and at_edge:
            labels[labels == i] = 0
    cell = np.where((labels > 0)[..., None], cell, 0)
    rows, cols = np.where(labels > 0)
    return cell[rows.min():rows.max() + 1, cols.min():cols.max() + 1]


def light(px):
    return px[..., :3].astype(float).mean(axis=-1)


def skin(sprite, window):
    """True on skin: skin-like hues at least 0.62 as light as the commonest one in the window."""
    r, g, b = np.moveaxis(sprite[..., :3].astype(float), -1, 0)
    spread = np.maximum(r - np.minimum(g, b), 1)
    hue, strength = 60 * (g - b) / spread, spread / np.maximum(r, 1)
    like = ((sprite[..., 3] > 0) & (r >= g) & (g >= b - 8) & (r >= 120)
            & (strength > 0.05) & (strength < 0.62) & (hue > 2) & (hue < 36))
    px = sprite[window][like[window]][:, :3]
    if not len(px):
        return like & False
    colors, counts = np.unique(px, axis=0, return_counts=True)
    return like & (light(sprite) > 0.62 * colors[counts.argmax()].mean())


def centre(sprite):
    """The one or two middle columns of an overworld figure, from its head."""
    cols = np.where(sprite[:len(sprite) // 2, :, 3].any(axis=0))[0]
    mid = (int(cols[0]) + int(cols[-1])) / 2
    return int(mid), int(mid + 0.5)


def overworld_chin(sprite):
    """Below half height, the last row of a run with skin across the middle: the neck is narrower."""
    h, (left, right) = len(sprite), centre(sprite)
    is_skin = skin(sprite, np.s_[int(0.35 * h):int(0.62 * h), max(left - 4, 0):right + 5])
    dark = light(sprite) < 60
    first, chin = round(0.5 * h) - 1, None
    for y in range(first, int(0.68 * h)):
        if is_skin[y, max(left - 3, 0):right + 4].sum() >= 4:
            chin = y
        elif chin is not None:
            break
        # A mask or beard hides the skin, so take the row before the dark lines beside the neck.
        elif y > first and dark[y + 1, left - 4:left - 1].any() and dark[y + 1, right + 2:right + 5].any():
            return y
    return chin


def face_patch(sprite):
    """The trainer's skin, and the patch of it most likely to be the face."""
    h, opaque, bright = len(sprite), sprite[..., 3] > 0, sprite[..., :3].min(axis=-1) > 185
    is_skin = skin(sprite, np.s_[int(0.1 * h):int(0.27 * h)])
    dark = opaque & (light(sprite) < 75)
    head = is_skin.copy()
    head[int(0.26 * h):] = False
    labels, n = ndimage.label(head, np.ones((3, 3)))
    body = np.where(opaque[int(0.3 * h):])[1].mean()
    best, face = 0, None
    for i, (rows, cols) in enumerate(ndimage.find_objects(labels), 1):
        area = (labels[rows, cols] == i).sum()
        box = np.s_[max(rows.start - 1, 0):rows.stop + 1, max(cols.start - 1, 0):cols.stop + 1]
        # Eyes tell a face from a raised hand, and so does hair above it.
        eyes = min((dark[box] & ndimage.binary_dilation((opaque & bright)[box], np.ones((1, 3)))).sum(), 4)
        hair = opaque[:rows.start, cols].mean() if rows.start else 0
        off = (cols.start + cols.stop) / 2 - body
        score = area * (1 + eyes) * np.exp(-off ** 2 / 288) * (0.2 + hair) if area >= 6 else 0
        if score > best:
            best, face = score, labels == i
    return is_skin, dark, face


def chin_features(sprite):
    """Rows that could be the chin, and what is skin and what is dark line around each of them."""
    is_skin, dark, face = face_patch(sprite)
    h = len(sprite)
    widths = face.sum(axis=1)
    width = np.clip(np.percentile(widths[widths > 0], 80), 8, 16)
    away = np.abs(np.arange(sprite.shape[1]) - np.median(np.where(face)[1]))
    jaw, middle = away <= 0.55 * width, away <= 0.3 * width
    last = np.where(face)[0].max()
    rows = np.arange(int(0.17 * h), int(0.33 * h))
    table = []
    for y in rows:
        height = ((y + 1) / h - 0.25) * 20
        table.append([height, height ** 2,
                      *(dark[y + d, jaw].mean() for d in (1, 2, 0, -1)),
                      *(is_skin[y + d, jaw].mean() for d in (1, 2, 0, -1, -3)),
                      is_skin[y, middle].mean(), is_skin[y + 1, middle].mean(), dark[y + 1, middle].mean(),
                      np.clip(last - y, -4, 4) / 4])
    return rows, np.array(table)


def chin_lesson(sprite, chin):
    """What the trainer finder learns from one hand mark: each row's features and how right it is."""
    rows, table = chin_features(sprite)
    want = np.where(rows == chin, 0.6, np.where(abs(rows - chin) == 1, 0.2, 0))
    return table, want / want.sum()


def fit_trainer_chin(lessons, pull=0.2, steps=4000, rate=0.05):
    """Weights that make the hand-marked row the likeliest one, by gradient descent."""
    # Short sprites have fewer rows. Rows that aren't there can never be the chin.
    most = max(len(want) for _, want in lessons)
    table = np.stack([np.pad(t, ((0, most - len(t)), (0, 0))) for t, _ in lessons])
    want = np.stack([np.pad(w, (0, most - len(w))) for _, w in lessons])
    missing = np.stack([np.arange(most) >= len(w) for _, w in lessons])
    weights = np.zeros(table.shape[2])
    for _ in range(steps):
        score = np.where(missing, -np.inf, table @ weights)
        likely = np.exp(score - score.max(axis=1, keepdims=True))
        miss = want - likely / likely.sum(axis=1, keepdims=True)
        weights -= rate * (2 * pull * weights - np.einsum("sr,srf->f", miss, table)) / len(lessons)
    return weights


def trainer_chin(sprite, weights):
    rows, table = chin_features(sprite)
    return int(rows[(table @ weights).argmax()])
