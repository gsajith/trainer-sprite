"""Bring a sprite's colors and its outline to the style of the reference sprites.

  ladder(cells, kind, skin, face) shades of each material on fixed steps of brightness
  settle_skin(cells, kind, skin)  the same for shades of the head the ladder left out
  outline(cells, kind)            black edge pixels, and a darker shade of the fill where the light falls
  face_skin(cells)                the skin color of a face that wasn't found by its eyes
  face_box(cells)                 where that face is
  skin_colors(cells, face)        the skin color of a head and the shades that touch it

The steps and the shares come from the reference sheets, measured in issue #42 by style/measure.py.
"""
import numpy as np
from scipy import ndimage

from snap import face_weight, skin_like

COLORS = 16  # most colors of a sprite that passes, without the clear pixels
SKIN = {"trainer": (1, 0.78, 0.62), "overworld": (1, 0.74, 0.38)}  # shades of the references' skin
HEAD = {"trainer": 0.36, "overworld": 0.6}  # rows that hold the largest heads, of all rows
CLOTH = {"trainer": 0.73, "overworld": 0.70}  # how light each shade of hair or cloth is against the one above
NO_SKIN = 0.75  # against the darkest step: anything darker is hair, a hat, a lens or a line
PALE = 0.8  # strength of a color against the skin's, below which it is cloth
SAME_SKIN = 40  # RGB distance from the skin color within which a cell is skin
BLACK = 45  # no channel above this: the outline, which is no shade of anything
INK = (16, 16, 24)
RIM = (48, 48, 56)  # the lit edge of black cloth and hair on the references
LIT = {"trainer": ("top", "left"), "overworld": ("top",)}  # sides where the outline is colored


def hue_and_strength(color):
    top, low = color.max(), color.min()
    if top - low <= 0.12 * top:
        return None, 0.0  # grey
    r, g, b = color
    turn = ((g - b) / (top - low), 2 + (b - r) / (top - low), 4 + (r - g) / (top - low))[int(color.argmax())]
    return 60 * turn % 360, (top - low) / top


def same_material(a, b, hues=14, strengths=0.2):
    """Whether two colors can be shades of one thing. The further off in hue, the closer in strength."""
    (hue, strength), (other, second) = hue_and_strength(a), hue_and_strength(b)
    if hue is None or other is None:
        return hue is other
    apart = min(abs(hue - other), 360 - abs(hue - other))
    return (apart / hues) ** 2 + ((strength - second) / strengths) ** 2 <= 1


def pale(color, skin):
    """Whether this color is too weak in hue to be a shade of the skin, as beige cloth is."""
    return hue_and_strength(color)[1] < PALE * hue_and_strength(skin)[1]


def ladder(cells, kind, skin=None, face=None, beige=False):
    """Every color moved to a step of its material's ladder, keeping its hue.

    A material is the colors of one hue and strength. Its ladder starts at its lightest common shade.
    Colors found mostly where face is true are eyes and glasses, which are no shaded material.
    With beige, a color much paler than the skin is cloth and stays off the skin's steps.
    """
    solid = cells[..., 3] > 0
    colors, index, counts = np.unique(cells[solid][:, :3], axis=0, return_inverse=True, return_counts=True)
    colors, out = colors.astype(float), colors.astype(float)
    left = [i for i in np.argsort(-counts) if colors[i].max() > BLACK]
    eyes = np.zeros(len(colors)) if face is None else np.bincount(index.reshape(-1), face[solid], len(colors)) / counts
    first = skin
    while left:
        seed = colors[left[0]] if first is None else first
        if first is None:
            group = [i for i in left if same_material(colors[i], seed) and (i == left[0] or eyes[i] <= 0.6)]
        else:  # an orange shirt is lighter than the skin it resembles, and brown hair is darker
            group = [i for i in left if same_material(colors[i], skin) and not (beige and pale(colors[i], skin))
                     and 0.85 * SKIN[kind][-1] < colors[i].mean() / skin.mean() < 1.1]
        if first is None and eyes[left[0]] > 0.6:
            left = left[1:]
        elif group:
            light = colors[group].mean(axis=1)
            if first is None:
                steps, base = CLOTH[kind] ** np.arange(8.0), best_start(light, counts[group], CLOTH[kind])
            else:
                steps, base = np.array(SKIN[kind]), first.mean()
            climb(colors, counts, np.array(group), base * steps, out)
            left = [i for i in left if i not in group]
        first = None
    cells = cells.copy()
    cells[solid, :3] = np.clip(np.round(out[index.reshape(-1)]), 0, 255)
    return cells


def best_start(light, counts, step):
    """The top of the ladder that moves these shades least."""
    rungs = np.log(light) / np.log(step)  # shades on one ladder share the part after the point
    tries = np.linspace(0, 1, 40, endpoint=False)
    off = (rungs[None] - tries[:, None] + 0.5) % 1 - 0.5
    part = tries[(off ** 2 @ counts).argmin()]
    return step ** (np.round(rungs - part).min() + part)


def climb(colors, counts, group, rungs, out):
    """Every color of the group to the brightness of its nearest rung, all on one rung in one color."""
    light = np.maximum(colors[group].mean(axis=1), 1)
    nearest = np.abs(np.log(light)[:, None] - np.log(rungs)).argmin(axis=1)
    for rung in np.unique(nearest):
        members = group[nearest == rung]
        color = np.average(colors[members], axis=0, weights=counts[members])
        out[members] = color * rungs[rung] / color.mean()


def face_skin(cells):
    """The skin of a face that wasn't found: the most, and the lightest, of one skin material low in the head."""
    tall = len(cells)
    middle = int(np.flatnonzero((cells[:tall // 5, :, 3] > 0).any(axis=0)).mean())
    reach = max(2, tall // 12)
    part = cells[int(0.15 * tall):int(0.36 * tall), max(0, middle - reach):middle + reach + 1].reshape(-1, 4)
    part = part[(part[:, 3] > 0) & skin_like(part[:, :3])][:, :3]
    if not len(part):
        return None
    colors, counts = np.unique(part, axis=0, return_counts=True)
    colors, light = colors.astype(float), colors.mean(axis=1)
    fits = np.array([8 < (hue_and_strength(c)[0] or 0) < 36 for c in colors])  # no red lens, no blond hair
    if not fits.any():
        return None
    alike = np.array([[same_material(a, b) and 0.75 < x / y < 1.3 for a, x in zip(colors, light)]
                      for b, y in zip(colors, light)])
    amount = (alike * fits) @ counts * fits * light
    group = np.flatnonzero(alike[amount.argmax()] & fits)
    group = group[np.argsort(-light[group])]
    share = np.cumsum(counts[group]) / counts[group].sum()
    return colors[group[np.argmax(share >= 0.3)]]


def face_box(cells):
    """Rows and columns of a trainer's face, with a margin: where a face usually is, cut to where its skin is.

    Glasses can stick out beside the skin, so the sides get a cell more. Without skin, or with too little for a
    face, it is the whole of the usual place.
    """
    tall, wide = cells.shape[:2]
    usual = face_weight(cells[..., 3] > 0) > 1
    skin = face_skin(cells)
    if skin is not None:
        near = usual & (cells[..., 3] > 0) & (np.linalg.norm(cells[..., :3] - skin, axis=2) < SAME_SKIN)
        ys, xs = np.where(near)
        if len(ys) and np.ptp(ys) >= 0.1 * tall and np.ptp(xs) >= 0.07 * tall:
            return slice(max(0, int(ys.min()) - 1), min(tall, int(ys.max()) + 2)), slice(max(0, int(xs.min()) - 2), min(wide, int(xs.max()) + 3))
    ys, xs = np.where(usual)
    return slice(int(ys.min()), int(ys.max()) + 1), slice(int(xs.min()), int(xs.max()) + 1)


def skin_colors(cells, face):
    """The skin colors of a head: the commonest one where face is true, and the shades that go with it.

    A color joins when it has a skin hue, is no greyer or redder and not much stronger, has 3 pixels or more, and
    most of them touch the skin found so far and are no higher than the face. So hair of a skin-like
    color mostly stays out, and so do red lenses and grey ones. A shadow several pixels deep, or in a color the
    hair has too, stays out as well: score.py counts by place instead, so that one it leaves off a step shows.
    """
    solid, left = cells[..., 3] > 0, {}
    for color in np.unique(cells[solid][:, :3], axis=0):
        hue, strength = hue_and_strength(color.astype(float))
        where = solid & (cells[..., :3] == color).all(axis=-1)
        if hue is not None and 8 < hue < 38 and color.max() > BLACK and where.sum() >= 3:
            left[tuple(color.tolist())] = where, strength, hue
    if not left:
        return []
    found = [max(left, key=lambda color: (left[color][0] & face).sum())]
    mask, strength, skin_hue = left.pop(found[0])
    low = np.arange(len(cells))[:, None] >= np.flatnonzero(face.any(axis=1))[0] - 0.12 * len(cells)
    while joins := [color for color, (where, own, hue) in left.items()
                    if 0.6 * strength < own < strength + 0.35 and skin_hue - hue < 9
                    and (where & ndimage.binary_dilation(mask, np.ones((3, 3)))).sum() >= 0.6 * where.sum()
                    and (where & low).sum() >= 0.6 * where.sum()]:
        for color in joins:
            mask = mask | left.pop(color)[0]
        found += joins
    return found


def settle_skin(cells, kind, skin, beige=False):
    """Shades of the head that go with its skin but are on none of its steps, moved to the nearest. beige is as in ladder."""
    steps, cells = np.array(SKIN[kind]), cells.copy()
    head = cells[:int(HEAD[kind] * len(cells))]
    face = np.linalg.norm(head[..., :3] - skin, axis=-1) < SAME_SKIN
    face[:int(0.55 * len(head))] = False
    for color in skin_colors(head, face) if face.any() else ():
        if beige and pale(np.array(color, float), skin):
            continue
        light = np.mean(color) / skin.mean()
        step = steps[np.abs(np.log(light / steps)).argmin()]
        if abs(light - step) > 0.03:
            where = (head[..., :3] == color).all(axis=-1) & (head[..., 3] > 0)
            # Shadows are redder than the skin they fall on, so they keep their hue.
            shade = skin if step == 1 else np.array(color) * step / light
            head[where, :3] = INK if light < NO_SKIN * steps[-1] else np.clip(np.round(shade), 0, 255)
    return cells


def edge_sides(cells):
    """The figure's pixels with nothing beside them on a side."""
    solid = np.pad(cells[..., 3] > 0, 1)
    side = {"left": (1, 1), "right": (1, -1), "top": (0, 1), "bottom": (0, -1)}
    return {name: (solid & ~np.roll(solid, step, axis))[1:-1, 1:-1] for name, (axis, step) in side.items()}


def lit_pixels(cells, kind):
    """The edge pixels the light falls on, and the pixels that are on no edge."""
    side = edge_sides(cells)
    lit = np.any([side[name] for name in LIT[kind]], axis=0) & ~side["right"] & ~side["bottom"]
    return lit, (cells[..., 3] > 0) & ~np.any(list(side.values()), axis=0)


def outline(cells, kind, darker, black=True, lit_edges=True):
    """One pixel around the figure: black, or where the light falls the fill's own darker shade.

    darker is how much darker, in percent. A shade the sprite has goes first, so few colors are added.
    Without black only the lit pixels change, and without lit_edges all of them are black.
    """
    lit, inside = lit_pixels(cells, kind)
    edge = (cells[..., 3] > 0) & ~inside
    shades = np.unique(cells[inside][:, :3], axis=0).astype(float)
    out, line = cells.copy(), 1 - darker / 100
    for y, x in np.argwhere(edge):
        if black:
            out[y, x, :3] = INK
        if not (lit_edges and lit[y, x]):
            continue
        if kind == "trainer":
            out[y, x, :3] = RIM
        if (fill := beside(cells, inside, y, x)) is not None:
            alike = [c for c in shades if same_material(c, fill) and c.mean() < 0.9 * fill.mean() and c.max() > BLACK]
            # Never the fill itself, or the edge would be gone.
            out[y, x, :3] = min(alike, key=lambda c: abs(c.mean() / fill.mean() - line)) if alike else np.round(fill * line)
    return out


def keep_lit(cells, kind, darker):
    """Dropping colors or moving shades of skin can turn a lit edge into its fill. Those pixels get the closest darker color that is left."""
    lit, inside = lit_pixels(cells, kind)
    left = np.unique(cells[cells[..., 3] > 0][:, :3], axis=0).astype(float)
    out = cells.copy()
    for y, x in np.argwhere(lit):
        fill = beside(cells, inside, y, x)
        if fill is not None and (cells[y, x, :3] == fill).all():
            below = left[left.mean(axis=1) < 0.9 * fill.mean()]
            if len(below):
                out[y, x, :3] = below[np.linalg.norm(below - fill * (1 - darker / 100), axis=1).argmin()]
    return out


def beside(cells, inside, y, x):
    """The commonest color that is no line, near this edge pixel."""
    for reach in (1, 2):
        window = np.s_[max(0, y - reach):y + reach + 1, max(0, x - reach):x + reach + 1]
        near = cells[window][inside[window]][:, :3]
        near = near[near.max(axis=1) > BLACK]
        if len(near):
            colors, counts = np.unique(near, axis=0, return_counts=True)
            return colors[counts.argmax()].astype(float)
    return None
