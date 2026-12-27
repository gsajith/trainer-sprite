# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy"]
# ///
"""Measure the reference sheets' style: sizes, heads-high, shades, outline, overworld face and body.

  uv run measure.py --examples DIR --out DIR
      writes DIR/numbers.json, exits 1 if a chin finder misses its pass rule
  uv run measure.py --self-test
      checks the measuring on small drawn sprites

Everything after the size table uses the adult standing set in marks.json.
"""
import argparse, json
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from scipy import ndimage

import sprites as s
from folders import outside_repo, refuses_repo

BLACK = 45  # an outline pixel with no channel above this counts as black
DARK = 90  # lightness below this counts as a line, the same limit as issue #36
ALIKE = 25  # degrees of hue between shades of one color area


def spread(values):
    if not len(values):
        return None
    v = np.array(values, float)
    return {"n": len(v), "min": round(v.min(), 2), "p10": round(np.percentile(v, 10), 2),
            "median": round(np.median(v), 2), "p90": round(np.percentile(v, 90), 2), "max": round(v.max(), 2)}


def share(part, whole):
    return round(float(part) / max(float(whole), 1), 3)


def standing(examples, kind):
    """The adult standing set and each sprite's chin: the hand mark where there is one."""
    marks = s.MARKS[kind]
    figures = s.load(examples, kind, marks["standing"])
    by_hand = {k: v for sample in marks["chin_checks"] for k, v in sample.items()}
    chins = {k: by_hand[k] if k in by_hand else s.overworld_chin(f) for k, f in figures.items()}
    return figures, {k: v for k, v in chins.items() if v is not None}


def check_chins(figures, samples, kind):
    """How many chins the finder puts within a row of the hand mark, per sample of hand marks.

    The trainer finder learns from the first two samples. There each sprite is judged by a finder
    that didn't learn from it, and the third sample by the finder fitted to all of the first two.
    """
    marks = {k: v for sample in samples for k, v in sample.items()}
    if kind == "trainer":
        lessons = {k: s.chin_lesson(figures[k], v) for sample in samples[:2] for k, v in sample.items()}
        frozen = s.fit_trainer_chin(list(lessons.values()))
        found = {k: s.trainer_chin(figures[k], frozen if k not in lessons else s.fit_trainer_chin(
            [lesson for j, lesson in lessons.items() if j != k])) for k in marks}
    else:
        found = {k: s.overworld_chin(figures[k]) for k in marks}
    good = {k: found[k] is not None and abs(found[k] - marks[k]) <= 1 for k in marks}
    return {"samples": [[sum(good[k] for k in sample), len(sample)] for sample in samples],
            "misses": {k: [marks[k], found[k]] for k in marks if not good[k]}}


def hue(color):
    r, g, b = (float(v) for v in color)
    top, low = max(r, g, b), min(r, g, b)
    if top - low < 0.12 * max(top, 1) or top < BLACK:
        return None  # grey, white or black
    turn = (g - b, 2 * (top - low) + b - r, 4 * (top - low) + r - g)[(r, g, b).index(top)]
    return 60 * turn / (top - low) % 360


def same_area(a, b):
    a, b = hue(a), hue(b)
    return a is b is None or None not in (a, b) and min(abs(a - b), 360 - abs(a - b)) <= ALIKE


def shades(pixels):
    """The commonest color area in these pixels, as its shades from light to dark. Black is left out."""
    pixels = pixels[(pixels[:, 3] > 0) & (pixels[:, :3].max(axis=1) > BLACK)][:, :3]
    if len(pixels) < 12:
        return None
    colors, counts = np.unique(pixels, axis=0, return_counts=True)
    colors = colors[counts >= max(2, 0.04 * len(pixels))]
    counts = counts[counts >= max(2, 0.04 * len(pixels))]
    if not len(colors):
        return None
    area = [c for c in colors if same_area(c, colors[counts.argmax()])]
    return sorted((round(float(np.mean(c))) for c in area), reverse=True)


def zones(sprite, chin):
    """Three bands of the figure. Colors of the lower face are taken out of the hair band."""
    h, below = len(sprite), len(sprite) - chin - 1
    middle = sprite[:, sprite.shape[1] // 4: -(sprite.shape[1] // 4)]
    hair = sprite[:round(0.55 * chin)].reshape(-1, 4)
    face = sprite[chin - 3:chin + 1][s.skin(sprite, np.s_[chin - 3:chin + 1])[chin - 3:chin + 1]]
    is_face = (hair[:, None] == np.unique(face, axis=0)[None]).all(axis=2).any(axis=1)
    return {"hair or hat": hair[~is_face],
            "top": middle[chin + 2: chin + 1 + round(0.45 * below)].reshape(-1, 4),
            "bottoms": sprite[h - round(0.42 * below): h - round(0.12 * below)].reshape(-1, 4)}


def tones(figures, chins):
    out = {}
    for zone in ("hair or hat", "top", "bottoms"):
        areas = [a for k, chin in chins.items() if (a := shades(zones(figures[k], chin)[zone]))]
        steps = [b / a for area in areas for a, b in zip(area, area[1:])]
        out[zone] = {"shades": dict(sorted(Counter(map(len, areas)).items())),
                     "next shade is this share as light": spread(steps)}
    return out


def skin_shades(sprite, chin, kind):
    """Skin shades of head and neck from light to dark, as colors, and a mask of their pixels.

    The skin mask that finds the face stops at 0.62 of the commonest shade, which would hide the
    darker ones. So this takes any brown to pink color with most of its pixels touching that mask.
    Hair of a skin-like color mostly doesn't.
    """
    h = len(sprite)
    base = s.skin(sprite, np.s_[int(0.1 * h):int(0.27 * h)] if kind == "trainer" else np.s_[int(0.35 * h):chin + 1])
    base[chin + 1:] = False
    touching = ndimage.binary_dilation(base, np.ones((3, 3)))
    solid = sprite[..., 3] > 0
    solid[chin + 3:] = False
    found, mask = [], np.zeros(solid.shape, bool)
    for color in np.unique(sprite[solid][:, :3], axis=0):
        where = solid & (sprite[..., :3] == color).all(axis=-1)
        tint = hue(color)
        if (tint is not None and tint < 36 and color[0] >= 75 and where.sum() >= 3
                and (where & touching).sum() >= 0.6 * where.sum()):
            found.append(color)
            mask |= where
    return sorted(found, key=lambda c: -c.mean()), mask


def skin_tones(figures, chins, kind):
    """How many skin shades, how light each is against the lightest, and where the shaded ones lie."""
    counts, ratios, rows = Counter(), {1: [], 2: [], 3: []}, []
    for k, chin in chins.items():
        colors, mask = skin_shades(figures[k], chin, kind)
        counts[len(colors)] += 1
        for i, ratio in ratios.items():
            if len(colors) > i:
                ratio.append(colors[i].mean() / colors[0].mean())
        if len(colors) >= 2:
            shadow = mask & (figures[k][..., :3] != colors[0]).any(axis=-1)
            rows.append([shadow[y].sum() / max(mask[y].sum(), 1) for y in range(chin - 5, chin + 1)])
    return {"shades": dict(sorted(counts.items())),
            **{f"{name} shade against the lightest": spread(ratios[i]) for i, name in ((1, "second"), (2, "third"), (3, "fourth"))},
            "shaded share of the skin, from 5 rows above the chin to the chin": np.mean(rows, axis=0).round(2).tolist()}


def edges(sprite):
    """Pixels with nothing beside them, per side, and all of them together."""
    solid = np.pad(sprite[..., 3] > 0, 1)
    side = {"left": (1, 1), "right": (1, -1), "top": (0, 1), "bottom": (0, -1)}
    side = {name: (solid & ~np.roll(solid, step, axis))[1:-1, 1:-1] for name, (axis, step) in side.items()}
    return side, np.any(list(side.values()), axis=0)


def outline(figures, chins):
    total, sides, inner = Counter(), {n: Counter() for n in ("left", "right", "top", "bottom")}, Counter()
    per_sprite, ratio, chin_line = [], [], []
    for k, chin in chins.items():
        sprite = figures[k]
        side, edge = edges(sprite)
        lum, solid = s.light(sprite), sprite[..., 3] > 0
        black = sprite[..., :3].max(axis=-1) <= BLACK
        dark = lum < DARK
        per_sprite.append(dark[edge].mean())
        for name, where in side.items():
            sides[name].update(all=where.sum(), black=(where & black).sum())
        for y, x in zip(*np.where(edge)):
            total["all"] += 1
            if black[y, x]:
                total["black"] += 1
                continue
            near = [(j, i) for j in range(max(y - 1, 0), min(y + 2, len(sprite)))
                    for i in range(max(x - 1, 0), min(x + 2, sprite.shape[1])) if solid[j, i] and not edge[j, i]]
            fills = [sprite[p][:3] for p in near if lum[p] > lum[y, x] + 8 and same_area(sprite[p][:3], sprite[y, x][:3])]
            if fills:
                total["darker shade of the fill"] += 1
                ratio.append(lum[y, x] / max(np.mean([f.mean() for f in fills]), 1))
            else:
                total["other dark" if dark[y, x] else "no line"] += 1
        h = len(sprite)
        inside = solid & ~edge
        for zone, rows in (("head", np.s_[:chin + 1]), ("chin to waist", np.s_[chin + 1:round(chin + 1 + 0.45 * (h - chin - 1))]),
                           ("waist to feet", np.s_[round(chin + 1 + 0.45 * (h - chin - 1)):])):
            inner[zone] += inside[rows].sum()
            inner[zone, "line"] += (inside & black)[rows].sum()
        chin_line.append(black[chin + 1][inside[chin + 1]].mean())
    kinds = ("black", "darker shade of the fill", "other dark", "no line")
    return {"edge pixels": {n: share(total[n], total["all"]) for n in kinds},
            "edge darker than 90, per sprite": spread(per_sprite),
            "colored line against its fill": spread(ratio),
            "black share by side": {n: share(c["black"], c["all"]) for n, c in sides.items()},
            "black share inside the figure": {z: share(inner[z, "line"], inner[z]) for z in ("head", "chin to waist", "waist to feet")},
            "black share of the row under the chin, outline left out": spread(chin_line)}


def eye(sprite, chin):
    """Where the pupils are and how big, for one pair mirrored about the centre.

    Looks up from the chin for the first row with skin between two small dark or colored marks, then
    follows the pair up. Returns None when hair, a hat or dark glasses cover the eyes.
    """
    left, right = s.centre(sprite)
    is_skin = s.skin(sprite, np.s_[int(0.35 * len(sprite)):chin + 1])
    white = (sprite[..., :3].min(axis=-1) > 150) & ~is_skin
    mark, dark = ~is_skin & ~white, s.light(sprite) < DARK
    pair = lambda what, y, d: bool(what[y, left - d] and what[y, right + d])
    for low in range(chin - 1, max(chin - 8, 0), -1):
        near = next((d for d in range(1, 4) if pair(mark, low, d)), None)
        if near is None or not is_skin[low, left - near + 1:right + near].all():
            continue
        wide = 2 if pair(mark, low, near + 1) else 1
        whites = pair(white, low, near + wide)
        if pair(mark, low, near + wide) or not (whites or pair(dark, low, near)):
            continue
        rows = 1
        # A fringe can cross the face between the eyes, so go by the whites where there are any.
        while rows < 4 and pair(mark, low - rows, near) and (
                pair(white, low - rows, near + wide) if whites else is_skin[low - rows, left - near + 1:right + near].all()):
            rows += 1
        return {"rows": rows, "lowest row above chin": chin - low, "gap": right - left - 1 + 2 * near,
                "pupil width": wide, "white": whites}
    return None


def mouth(sprite, chin, eyes):
    """A centred mark 2 or 4 wide below the eyes: its row above the chin, width and whether it is dark."""
    left, right = s.centre(sprite)
    lum = s.light(sprite)
    for y in range(chin - eyes["lowest row above chin"] + 1, chin + 1):
        row = sprite[y]
        for d in (0, 1):
            inside, beside = row[left - d:right + d + 1], (row[left - d - 1], row[right + d + 1])
            if (inside == inside[0]).all() and (beside[0] == beside[1]).all() and (inside[0] != beside[0]).any():
                return chin - y, right - left + 1 + 2 * d, bool(lum[y, left] < lum[y, left - d - 1])
    return None


def faces(figures, chins):
    seen = {k: e for k, c in chins.items() if (e := eye(figures[k], c))}
    drawn = {k: m for k, e in seen.items() if (m := mouth(figures[k], chins[k], e))}
    count = lambda values: {str(k): v for k, v in Counter(values).most_common()}
    size = {k: f"{e['pupil width']}x{e['rows']}" for k, e in seen.items()}
    return {"eyes found": len(seen), "no eyes found": sorted(set(chins) - set(seen)),
            "pupil width x height": count(size.values()),
            "white beside the pupil": count(e["white"] for e in seen.values()),
            "columns between pupils": count(e["gap"] for e in seen.values()),
            "top eye row, rows above the chin": count(e["lowest row above chin"] + e["rows"] - 1 for e in seen.values()),
            "lowest eye row, rows above the chin": count(e["lowest row above chin"] for e in seen.values()),
            "mouths found": len(drawn), "mouth width": count(m[1] for m in drawn.values()),
            "mouth row, rows above the chin": count(m[0] for m in drawn.values()),
            "mouth darker than the skin beside it": count(m[2] for m in drawn.values()),
            "layouts: pupil, clear rows, mouth rows above the chin": count(
                f"{size[k]}, {seen[k]['lowest row above chin'] - m[0] - 1}, {m[0]}" for k, m in drawn.items())}


def runs(row):
    labels, n = ndimage.label(row)
    return [(c.start, c.stop) for (c,) in ndimage.find_objects(labels)]


def bodies(figures, chins):
    shape, color, feet, hands, widths = [], [], Counter(), [], {"head": [], "shoulders": [], "arms": [], "feet": []}
    for k, chin in chins.items():
        sprite = figures[k]
        left, right = s.centre(sprite)
        reach = max(left, sprite.shape[1] - 1 - right)
        wide = np.pad(sprite, ((0, 0), (reach - left, reach - (sprite.shape[1] - 1 - right)), (0, 0)))
        body, back = wide[chin + 1:], wide[chin + 1:, ::-1]
        a, b = body[..., 3] > 0, back[..., 3] > 0
        shape.append((a & b).sum() / (a | b).sum())
        color.append((a & b & (body == back).all(axis=-1)).sum() / (a | b).sum())
        solid = sprite[..., 3] > 0
        span = lambda y: int(np.ptp(np.where(solid[y])[0])) + 1
        last = runs(solid[-1])
        feet[" gap ".join(str(q - p) for p, q in last) + (f", {last[1][0] - last[0][1]} apart" if len(last) == 2 else "")] += 1
        widths["head"].append(max(map(span, range(chin + 1))))
        widths["shoulders"].append(span(chin + 2))
        widths["arms"].append(max(map(span, range(chin + 1, len(sprite) - 3))))
        widths["feet"].append(span(-1))
        is_skin = s.skin(sprite, np.s_[int(0.35 * len(sprite)):chin + 1])
        rows = [y for y in range(chin + 3, len(sprite) - 2) if is_skin[y, :left - 3].any() and is_skin[y, right + 4:].any()]
        if rows:
            hands.append(len(sprite) - 1 - max(rows))
    return {"mirrored shape": spread(shape), "mirrored shape and color": spread(color),
            "fully mirrored shape": share(sum(v == 1 for v in shape), len(shape)),
            "bottom row, foot widths": dict(feet.most_common(6)),
            "widths": {k: spread(v) for k, v in widths.items()}, "lowest hand row, rows above the feet": spread(hands)}


def sizes(examples, kind):
    marks = s.MARKS[kind]
    out = {}
    for name, ids in {"standing": marks["standing"], **marks["left_out"]}.items():
        figures = s.load(examples, kind, ids).values()
        out[name] = {"height": spread([f.shape[0] for f in figures]), "width": spread([f.shape[1] for f in figures])}
    return out


def measure(examples, kind):
    figures, chins = standing(examples, kind)
    samples = s.MARKS[kind]["chin_checks"]
    checked = s.load(examples, kind, [name for sample in samples for name in sample])
    out = {"sizes": sizes(examples, kind), "chin finder": check_chins(checked, samples, kind),
           "head rows": spread([c + 1 for c in chins.values()]),
           "heads high": spread([len(figures[k]) / (c + 1) for k, c in chins.items()]),
           "colors": spread([len(np.unique(f[f[..., 3] > 0], axis=0)) for f in figures.values()]),
           "tones": tones(figures, chins), "skin": skin_tones(figures, chins, kind), "outline": outline(figures, chins)}
    if kind == "overworld":
        out |= {"face": faces(figures, chins), "body": bodies(figures, chins)}
    return out


def passes(numbers):
    """The rule from issue #42: within a row of the hand mark on 18 of 20 checked sprites per type."""
    return all(numbers[kind]["chin finder"]["samples"][0][0] >= 18 for kind in s.CELL)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--examples", type=Path)
    p.add_argument("--out", type=outside_repo)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        import selftest
        refuses_repo(p, "--out")
        selftest.run()
    elif not (args.examples and args.out):
        p.error("--examples and --out are needed")
    else:
        with ProcessPoolExecutor(2) as pool:
            numbers = dict(zip(s.CELL, pool.map(measure, [args.examples] * 2, s.CELL)))
        args.out.mkdir(parents=True, exist_ok=True)
        (args.out / "numbers.json").write_text(json.dumps(numbers, indent=1))
        print(json.dumps(numbers, indent=1))
        if not passes(numbers):
            raise SystemExit("A chin finder missed its pass rule")
