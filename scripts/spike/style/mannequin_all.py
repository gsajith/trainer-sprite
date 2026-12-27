# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy"]
# ///
"""Turn every trainer sprite in a folder into a plain mannequin, measure it and draw sheets to pick from.

  uv run mannequin_all.py --examples DIR --out DIR
      reads DIR/trainer-all, writes ID.png at true size, sheet-*.png and measurements.csv,
      exits 1 if a check fails
  uv run mannequin_all.py --self-test
      checks the drawing, the measuring and the sheet on small drawn figures

A mannequin is one grey inside the source's outline, with a line under the jaw to end the head. Its
solid pixels are those of the source's largest piece, apart from closed nets and erased items. The
picks in mannequins.json keep their hand-drawn lines. Things that float free of the figure go, so a
source's height is its height without them. Hand marks and the rules for the two marks made by eye
are in mannequin_all.json. The output derives from the reference sprites, so it never goes in the repo.

Build, by rule. The waist is the narrowest row between a quarter and three eighths of the way from
chin to feet, above where the legs part, taking the widest unbroken run of each row.
  child     drawn upright and under 60 rows tall
  slim      waist nearer the slim pick of mannequins.json than the average one
  broad     waist nearer the broad pick than the average one
  average   the rest
Coats, skirts and arms held against the body count as waist: the rule reads the outline, not the person.
"""
import argparse, csv, json, sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

import sprites as s
from build import CANVAS, picture
from mannequin import PAPER, PICKS, boxes, draw, on_canvas, strays
from measure import runs
from folders import outside_repo, refuses_repo

KIND = "trainer"
MARKS = json.loads((Path(__file__).parent / "mannequin_all.json").read_text())
CHOSEN = {"6.7": "already chosen, 3A"}
CHILD_ROWS = 60
NET = 6  # this many one-pixel holes touching at their corners are a net
BUILDS = ("slim", "average", "broad", "child")
LAST = "more than a person"  # the group at the end of the sheet
ZOOM, COLUMNS, ROWS = 4, 4, 6


def largest(sprite):
    """A mask of the largest connected piece, and the slices that crop to it."""
    labels, _ = ndimage.label(sprite[..., 3] > 0, np.ones((3, 3)))
    solid = labels == np.bincount(labels[labels > 0]).argmax()
    return solid, ndimage.find_objects(solid.astype(int))[0]


def tidy(sprite):
    """The largest connected piece, cropped, with nets closed, or they would be all outline."""
    solid, crop = largest(sprite)
    out = np.where(solid[..., None], sprite, 0)
    holes, n = ndimage.label(~solid)
    single = np.isin(holes, np.flatnonzero(np.bincount(holes.ravel()) == 1))
    nets, n = ndimage.label(single, np.ones((3, 3)))
    for i in range(1, n + 1):
        net = nets == i
        if net.sum() >= NET:
            out[net] = out[ndimage.binary_dilation(net) & solid][0]
    return out[crop]


def jaw(face, chin):
    """A shallow bowl under the face, the shape the hand-drawn jaws have."""
    return [[face - 5, chin - 2], [face - 3, chin], [face - 1, chin + 1], [face + 1, chin + 1],
            [face + 3, chin], [face + 5, chin - 2]]


def plain(sprite, chin, pick):
    out = draw(KIND, sprite, chin, pick, False)
    # A light pixel shut in by lines joins them.
    for x, y in strays(out):
        near = out[max(y - 1, 0):y + 2, max(x - 1, 0):x + 2].reshape(-1, 4)
        near = near[(near[:, 3] > 0) & (near != out[y, x]).any(axis=1)]
        if len(near):
            out[y, x] = near[0]
    return out


def waist(figure, chin):
    solid, below = figure[..., 3] > 0, len(figure) - chin - 1
    rows = range(chin + 1 + below // 4, chin + 1 + 3 * below // 8)
    return min(max(b - a for a, b in runs(solid[y])) for y in rows)


def build_of(rows, width, upright, anchors):
    """anchors: the waists of the slim, average and broad picks."""
    slim, average, broad = anchors
    if upright and rows < CHILD_ROWS:
        return "child"
    return "slim" if 2 * width < slim + average else "broad" if 2 * width > average + broad else "average"


def problems(sprite, canvas, erase=()):
    """The pass rules, checked on the finished canvas against the source as cut from its sheet.

    Nets are found again here, not taken from tidy, so a clean-up step can't excuse what it filled.
    """
    side, found = CANVAS[KIND][0], []
    if canvas.shape != (side, side, 4):
        return [f"canvas is {canvas.shape}"]
    solid = canvas[..., 3] > 0
    rows = np.where(solid.any(axis=1))[0]
    mask, crop = largest(sprite)
    piece = mask[crop]
    if np.ptp(rows) + 1 != len(piece):
        found.append(f"{np.ptp(rows) + 1} rows tall, source is {len(piece)}")
    place = lambda m: on_canvas(KIND, np.repeat(m[..., None], 4, axis=2))[..., 3] > 0
    source, kept = place(piece), place(piece & ~boxes(piece.shape, erase))
    # A net: NET or more one-pixel holes, each shut in on four sides, touching at their corners.
    holes = ~source & (ndimage.convolve(source.astype(int), [[0, 1, 0], [1, 0, 1], [0, 1, 0]], mode="constant") == 4)
    groups = ndimage.label(holes, np.ones((3, 3)))[0]
    nets = holes & (np.bincount(groups.ravel())[groups] >= NET)
    added, missing = (solid & ~source & ~nets).sum(), (kept & ~solid).sum()
    if added or missing:
        found.append(f"{added} solid pixels added, {missing} missing")
    if ndimage.label(solid, np.ones((3, 3)))[1] != 1:
        found.append("more than one piece")
    if lone := strays(canvas):
        found.append(f"stray pixels at {lone}")
    return found


def heads_high(rows, top, chin):
    """From the top of the head down, so a raised hand or an umbrella doesn't count."""
    return (rows - top) / (chin + 1 - top)


def order(rows):
    """Build groups in turn, fewest heads high first, with the sprites that hold more than a person last."""
    groups = (*BUILDS, LAST)
    return {g: sorted((r for r in rows if r["group"] == g), key=lambda r: (r["heads_high"], r["id"])) for g in groups}


def sheets(rows, art):
    """(name, image) per page. A cell is the mannequin and its source at one zoom, feet on one line."""
    big, gap = CANVAS[KIND][0] * ZOOM, 16
    cell = (2 * big + 2 * gap, big + 100)
    for group, members in order(rows).items():
        pages = [members[i:i + COLUMNS * ROWS] for i in range(0, len(members), COLUMNS * ROWS)]
        for n, page in enumerate(pages, 1):
            im = Image.new("RGB", (COLUMNS * cell[0] + gap, -(-len(page) // COLUMNS) * cell[1] + 60), PAPER)
            pen = ImageDraw.Draw(im)
            pen.text((gap, 10), f"{group}, {len(members)} sprites, page {n} of {len(pages)}", fill="black", font_size=34)
            for i, row in enumerate(page):
                x, y = i % COLUMNS * cell[0] + gap, i // COLUMNS * cell[1] + 60
                chosen = CHOSEN.get(row["id"])
                pen.rectangle((x, y, x + cell[0] - gap, y + cell[1] - gap), outline=(200, 30, 30) if chosen else (120, 150, 165),
                              width=5 if chosen else 1)
                pen.text((x + 10, y + 6), row["id"], fill="black", font_size=32)
                pen.text((x + 90, y + 14), f"{row['heads_high']:.1f} heads high" + (f", {row['pose']}" if row["pose"] else ""),
                         fill="black", font_size=22)
                notes = [note for note in (chosen, row["holds_more"], row["mostly_outfit"] and "mostly outfit") if note]
                pen.text((x + 10, y + 46), ", ".join(notes), fill=(170, 20, 20), font_size=22)
                for j, canvas in enumerate(art[row["id"]]):
                    p = picture(canvas, ZOOM)
                    im.paste(p, (x + 6 + j * big, y + 76), p)
            yield f"sheet-{group.replace(' ', '-')}-{n}", im


def self_test():
    from selftest import BLACK, HAIR, SHIRT, SKIN, PERSON, draw as drawn
    person = drawn(PERSON).repeat(3, 0).repeat(3, 1)
    chin, tall, wide = 41, *person.shape[:2]
    # A net in a raised hand, and a spark that floats free above everything.
    held = np.pad(person, ((6, 0), (0, 12), (0, 0)))
    held[2:62, wide - 3:wide + 9] = SHIRT
    held[4:12:2, wide + 1:wide + 7:2] = held[5:12:2, wide + 2:wide + 7:2] = 0
    held[0, 0] = BLACK
    clean = tidy(held)
    assert clean.shape == (tall + 4, wide + 9, 4), clean.shape
    assert (clean[:12, wide + 1:wide + 7, 3] > 0).all(), "the net is still open"
    ring = np.full((9, 9, 4), 255, np.uint8)
    ring[4, 4] = ring[5, 5] = 0
    assert (tidy(ring) == ring).all(), "closed a gap that is part of the shape"

    # A clean-up step that fills the gap between the legs keeps every other rule green.
    gap = np.zeros((20, 12, 4), np.uint8)
    gap[:, 2:10] = SHIRT
    gap[10:, 5:7] = 0
    assert problems(gap, on_canvas(KIND, gap[:, 2:10])) == []
    filled = gap[:, 2:10].copy()
    filled[10:, 3:5] = SHIRT
    assert problems(gap, on_canvas(KIND, filled)) == ["20 solid pixels added, 0 missing"]
    # A net may be closed, a lone hole may not, and only an erase box may take pixels away.
    block = np.full((9, 9, 4), 255, np.uint8)
    net = block.copy()
    net[range(1, 1 + NET), range(1, 1 + NET)] = 0
    assert problems(net, on_canvas(KIND, block)) == []
    holed = block.copy()
    holed[4, 4] = 0
    assert problems(holed, on_canvas(KIND, block)) == ["1 solid pixels added, 0 missing"]
    cut = block.copy()
    cut[3:5, :2] = 0
    assert problems(block, on_canvas(KIND, cut)) == ["0 solid pixels added, 4 missing"]
    assert problems(block, on_canvas(KIND, cut), [[0, 3, 1, 4]]) == []

    pick = {"erase": [], "lines": [jaw(26, chin)]}
    figure = plain(person, chin, pick)
    assert (figure[..., 3] == person[..., 3]).all() and figure[chin + 1, 26, 0] < 100 < figure[chin - 4, 26, 0]
    canvas = on_canvas(KIND, figure)
    assert problems(person, canvas) == [], problems(person, canvas)
    # The tallest sprites are 79 rows, more than there is above the usual foot line.
    column = np.full((79, 10, 4), HAIR, np.uint8)
    assert problems(column, on_canvas(KIND, plain(column, chin, {"erase": [], "lines": []}))) == []
    top, left = np.argwhere(canvas[..., 3] > 0).min(axis=0)
    for word, where, value in (("rows tall", np.s_[top], 0), ("piece", np.s_[top + 40], 0),
                               ("stray", np.s_[top + 20, left + 26], (1, 2, 3, 255))):
        bad = canvas.copy()
        bad[where] = value
        assert word in " ".join(problems(person, bad)), word
    assert "canvas" in " ".join(problems(person, canvas[:-1]))

    # Hands hang beside the body with a gap, so the waist is the body alone. The legs part above the
    # middle, and one leg is not the waist.
    block = np.zeros((70, 40, 4), np.uint8)
    block[:20, 10:30] = block[20:, 12:28] = SKIN
    block[25:60, 2:8] = SKIN
    block[41:, 19:21] = 0
    assert waist(block, 19) == 16
    anchors = (10, 14, 20)
    assert [build_of(70, w, True, anchors) for w in (11, 12, 17, 18)] == ["slim", "average", "average", "broad"]
    assert build_of(59, 12, True, anchors) == "child" != build_of(59, 12, False, anchors)
    assert build_of(60, 12, True, anchors) == "average"
    assert heads_high(70, 0, 19) == 3.5 and heads_high(80, 10, 29) == 3.5

    row = lambda i, group, heads: {"id": i, "group": group, "heads_high": heads, "pose": "", "holds_more": "", "mostly_outfit": ""}
    rows = [row("1.0", LAST, 1), row("1.1", "slim", 4), row("1.2", "slim", 3), row("1.3", "child", 2)]
    assert [r["id"] for g in order(rows).values() for r in g] == ["1.2", "1.1", "1.3", "1.0"]
    many = [row(f"2.{i}", "slim", 3) for i in range(COLUMNS * ROWS + 1)]
    pages = [name for name, _ in sheets(many, {r["id"]: (canvas, canvas) for r in many})]
    assert pages == ["sheet-slim-1", "sheet-slim-2"], pages
    print("ok")


def main(examples, out):
    ids = [f"{int(p.stem[1:3])}.{p.stem[4:]}" for p in sorted((examples / "trainer-all").glob("t*.png"))]
    chins = {k: v for sample in s.MARKS[KIND]["chin_checks"] for k, v in sample.items()} | MARKS["chins"]
    if set(ids) != set(chins):
        sys.exit(f"sprites without a chin mark, or marks without a sprite: {sorted(set(ids) ^ set(chins))}")
    picks = {pick["id"]: pick for pick in PICKS[KIND]}
    low = set(s.MARKS[KIND]["left_out"]["crouching, kneeling or sitting"])
    cut = s.load(examples, KIND, ids)
    sources = {i: tidy(sprite) for i, sprite in cut.items()}
    figures = {i: plain(sprite, chins[i], picks.get(i) or {"erase": [], "lines": [jaw(MARKS["faces"][i], chins[i])]})
               for i, sprite in sources.items()}
    waists = {i: waist(figure, chins[i]) for i, figure in figures.items()}
    anchors = [waists[next(i for i, pick in picks.items() if pick["build"] == build)] for build in BUILDS[:3]]
    print(f"waists of the slim, average and broad picks: {anchors}")

    out.mkdir(parents=True, exist_ok=True)
    rows, art, ok = [], {}, True
    for i, figure in figures.items():
        art[i] = on_canvas(KIND, figure), on_canvas(KIND, sources[i])
        if found := problems(cut[i], art[i][0], picks.get(i, {}).get("erase", [])):
            ok = False
            print(f"{i}: {'; '.join(found)}")
        cols = np.where(figure[..., 3].any(axis=0))[0]
        build = build_of(len(figure), waists[i], i not in low, anchors)
        more = next((why for why, which in MARKS["holds_more"].items() if i in which), "")
        rows.append({"id": i, "group": LAST if more else build, "build": build,
                     "heads_high": round(heads_high(len(figure), MARKS["tops"].get(i, 0), chins[i]), 2),
                     "height": len(figure), "width": int(np.ptp(cols)) + 1, "waist": waists[i],
                     "mostly_outfit": "yes" if i in MARKS["mostly_outfit"] else "", "holds_more": more,
                     "pose": "crouching or sitting" if i in low else "", "chosen": CHOSEN.get(i, "")})
        picture(art[i][0], 1).save(out / f"{i}.png")
    for name, page in sheets(rows, art):
        page.save(out / f"{name}.png", optimize=True)
    with (out / "measurements.csv").open("w", newline="") as f:
        table = csv.DictWriter(f, rows[0], lineterminator="\n")
        table.writeheader()
        table.writerows(r for group in order(rows).values() for r in group)
    print(", ".join(f"{len(members)} {group}" for group, members in order(rows).items()), f"= {len(rows)} mannequins")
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
