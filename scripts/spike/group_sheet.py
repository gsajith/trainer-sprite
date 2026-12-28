# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==13.0.0", "numpy==2.5.5", "scipy==1.18.1"]
# ///
"""The results sheet for photos of several people: one sprite of everybody beside one sprite per person. No model calls.

  uv run group_sheet.py --out DIR --step finish
      cleans DIR/raw/*.png into DIR/sprites/
  uv run group_sheet.py --out DIR --step blind
      writes DIR/blind/*.png, one tile per person in random order under a code, and DIR/codes.json, which says whose each is
  uv run group_sheet.py --out DIR --step sheet
      writes DIR/sheet.html from the scores, for a screen 390 px wide
  uv run group_sheet.py --self-test

DIR/drawings.json lists the drawings: id, photo, way ("together" or "each"), people (places in the photo from the left,
from 0), cost and seconds. A drawing of everybody on another canvas than 128 by 80 has "canvas": [columns, rows]. One made
up for the sheet has "must_fail": true, and its own PNG in DIR/sprites/.
DIR/photos.json holds, per photo: file (its name in DIR/photos/), title, boxes (the crop of each person) and people (what to look for on each).
DIR/scores.json holds, per code: each of RULES as true or false, small (how many small things are wrong) and words. And
"counts": the number of people seen in each drawing of everybody, by its id. Score the tiles before looking at codes.json,
and count after, because the whole drawing shows the way.
DIR/notes.json holds the words around the results: title, and the lines at the top and the end.
"""
import argparse, base64, html, io, json, random, tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageOps

import clean as c
from folders import outside_repo, refuses_repo

WIDE, TALL = 128, 80  # columns and rows of the canvas for everybody
BLOCK = 12  # raw pixels to a sprite pixel, as the prompt asks
SPECK = 0.05  # of the largest figure. Anything smaller is no person
LEAST_ROWS = 40  # a figure beside a taller one keeps its height down to this
ROOM = 366  # pixels across the sheet on a phone of 390
HEAD_ROWS = 16  # rows from the top in which only heads are, so the gaps between people show
RULES = {"whole": "a whole figure of their own", "hair": "hair", "clothes": "top and bottoms", "skin": "skin",
         "reads": "both eyes and the pose"}
WAYS = {"together": "One sprite of everybody", "each": "One sprite per person"}


def figures(rgb):
    """The mask of each separate figure, and the background color. clean.py keeps the largest figure, so each it finds is
    painted over for the next."""
    left, found = rgb.copy(), []
    key = c.key_background(rgb)[1].astype(np.uint8)  # clean.py's own, or a figure painted over could be found again
    while True:
        mask = c.key_background(left)[0]
        if not mask.any() or found and mask.sum() < SPECK * found[0].sum():
            return found, key
        found.append(mask)
        left[mask] = key


def together(image, people, columns=WIDE, tall=TALL):
    """The sprite of everybody: each separate figure through the standard cleanup, put back where it was drawn. The canvas
    is in the middle of the raw picture."""
    rgb = np.asarray(image.convert("RGB"))
    over, beside = (rgb.shape[0] - tall * BLOCK) / 2, (rgb.shape[1] - columns * BLOCK) / 2
    canvas, (masks, key) = np.zeros((tall, columns, 4), np.uint8), figures(rgb)
    usual = c.CANVASES["trainer"]
    c.CANVASES["trainer"] = usual._replace(width=columns, height=tall)
    try:
        for mask in masks:
            alone = np.full_like(rgb, key)
            alone[mask] = rgb[mask]
            held = max(1, people - len(masks) + 1)  # the most people this figure can be, when some of them touch
            settings = c.preset("standard", "trainer") | {"fewest": LEAST_ROWS, "most": tall, "colors": min(64, 16 * held)}
            if held > 1:  # these two steps go by one face
                settings |= {"skin": False, "whole": False}
            file, _ = c.cleaned(Image.fromarray(alone), "trainer", settings)
            figure = c.crop(np.asarray(Image.open(io.BytesIO(file)).convert("RGBA")))
            ys, xs = np.where(mask)
            high, wide = figure.shape[:2]
            x = int(np.clip(round(((xs.min() + xs.max()) / 2 - beside) / BLOCK - wide / 2), 0, columns - wide))
            y = int(np.clip(round((ys.max() + 1 - over) / BLOCK) - high, 0, tall - high))
            solid = figure[..., 3] > 0
            canvas[y:y + high, x:x + wide][solid] = figure[solid]
    finally:
        c.CANVASES["trainer"] = usual
    return canvas


def cuts(sprite, people):
    """The columns that part the people, halfway between their heads, or evenly when the heads don't show as many."""
    solid = c.crop(sprite)[:HEAD_ROWS, :, 3] > 0
    start = int(np.flatnonzero(sprite[..., 3].any(axis=0))[0])
    used = np.flatnonzero(np.diff(np.r_[0, solid.any(axis=0), 0]))
    heads = [(a, b) for a, b in used.reshape(-1, 2) if b - a >= 4]
    if len(heads) == people:
        inner = [(a[1] + b[0]) // 2 for a, b in zip(heads, heads[1:])]
    else:
        inner = [round(solid.shape[1] * n / people) for n in range(1, people)]
    return [start, *(start + at for at in inner), start + solid.shape[1]]


def read(folder, name):
    return json.loads((folder / name).read_text())


def sprite_of(folder, drawing, colors=""):
    return np.asarray(Image.open(folder / "sprites" / f"{drawing['id']}{colors}.png").convert("RGBA"))


def finish_all(folder):
    (folder / "sprites").mkdir(exist_ok=True)
    for drawing in read(folder, "drawings.json"):
        if drawing.get("must_fail"):
            continue
        with Image.open(folder / "raw" / f"{drawing['id']}.png") as image:
            if drawing["way"] == "each":
                (folder / "sprites" / f"{drawing['id']}.png").write_bytes(c.cleaned(image, "trainer")[0])
                continue
            sprite = together(image, len(drawing["people"]), *drawing.get("canvas", ()))
        Image.fromarray(sprite).save(folder / "sprites" / f"{drawing['id']}.png")
        # The same in the colors one sprite may have today.
        Image.fromarray(c.fewest_colors(sprite, 16, together=True)).save(folder / "sprites" / f"{drawing['id']}-16.png")


def blind(folder, seed=None):
    """A tile per drawn person: the person in the photo, what to look for, and the sprite at 6 times and at its own size."""
    if (folder / "codes.json").exists():
        raise SystemExit("codes.json exists. New codes would give every score to somebody else: move it, blind/ and scores.json away first")
    photos, order, codes = read(folder, "photos.json"), [], {}
    for drawing in read(folder, "drawings.json"):
        sprite, people = sprite_of(folder, drawing), drawing["people"]
        edges = cuts(sprite, len(people))
        order += [(drawing, person, sprite[:, a:b]) for person, a, b in zip(people, edges, edges[1:])]
    random.Random(seed).shuffle(order)
    (folder / "blind").mkdir(exist_ok=True)
    for n, (drawing, person, part) in enumerate(order, 1):
        code, photo = f"T{n:02}", photos[drawing["photo"]]
        codes[code] = {"drawing": drawing["id"], "person": person}
        tile = Image.new("RGB", (1100, 600), (200, 200, 200))
        with Image.open(folder / "photos" / photo["file"]) as whole:
            seen = ImageOps.contain(whole.convert("RGB").crop(photo["boxes"][person]), (400, 480))
        tile.paste(seen, (10, 10))
        figure = Image.fromarray(part)
        large = figure.resize((figure.width * 6, figure.height * 6), Image.Resampling.NEAREST)
        tile.paste(large, (420, 10), large)
        tile.paste(figure, (1000, 10), figure)
        pen = ImageDraw.Draw(tile)
        pen.text((1000, 120), code, fill="black", font_size=30)
        for line, (name, said) in enumerate(photo["people"][person].items()):
            pen.text((10 + line % 2 * 540, 496 + line // 2 * 20), f"{name}: {said}", fill="black", font_size=14)
        tile.save(folder / "blind" / f"{code}.png")
    (folder / "codes.json").write_text(json.dumps(codes, indent=1))


def misses(score):
    """What this person fails on. One small thing, such as the shoes, may be wrong."""
    return [said for rule, said in RULES.items() if not score[rule]] + (["more than one small thing"] if score["small"] > 1 else [])


def judged(drawings, codes, scores):
    """Per drawing id: the scores by person, and per photo and way whether it passes. Its count must be exact and all its people pass."""
    people = {drawing["id"]: {} for drawing in drawings}
    for code, at in codes.items():
        people[at["drawing"]][at["person"]] = scores[code]
    passed = {}
    for drawing in drawings:
        at = (drawing["photo"], drawing["way"], bool(drawing.get("must_fail")))
        right = drawing["way"] == "each" or scores["counts"][drawing["id"]] == len(drawing["people"])
        passed[at] = passed.get(at, True) and right and not any(misses(score) for score in people[drawing["id"]].values())
    return people, passed


def enlarged(sprites):
    """The figures without the clear canvas around them, all as many whole times larger as the widest has room for."""
    arts = [Image.fromarray(c.crop(sprite)) for sprite in sprites]
    times = min(4, ROOM // max(art.width for art in arts))
    return "".join(shown(art, art.width * times) for art in arts)


def shown(image, wide):
    """An <img> of a picture held in the page itself."""
    file = io.BytesIO()
    image.save(file, *(("JPEG",) if image.mode == "RGB" else ("PNG",)))
    kind = "jpeg" if image.mode == "RGB" else "png"
    return f'<img style="width:{wide}px" src="data:image/{kind};base64,{base64.b64encode(file.getvalue()).decode()}" alt="">'


STYLE = f"""body{{font:16px/1.4 system-ui;margin:0 auto;padding:12px;max-width:{ROOM}px;background:#fff;color:#111}}
img{{image-rendering:pixelated;display:block;max-width:100%}}h1{{font-size:22px}}h2{{font-size:20px;margin:32px 0 8px;border-top:3px solid #111;padding-top:12px}}
h3{{font-size:17px;margin:20px 0 6px}}.art{{background:#d5dbe0;padding:4px 0;display:flex;flex-wrap:wrap;justify-content:center;gap:4px}}
.yes{{color:#0a6b2d}}.no{{color:#b3140a}}li{{margin:6px 0}}ul{{padding-left:20px}}.small{{font-size:14px;color:#444}}"""


def sheet(folder):
    photos, drawings, codes, scores = (read(folder, f"{name}.json") for name in ("photos", "drawings", "codes", "scores"))
    people, passed = judged(drawings, codes, scores)
    notes = read(folder, "notes.json")
    page = [f"<h1>{html.escape(notes['title'])}</h1>", *(f"<p>{html.escape(line)}</p>" for line in notes["top"])]
    for name, photo in photos.items():
        here = [at for at in passed if at[0] == name]
        if not here:
            continue
        with Image.open(folder / "photos" / photo["file"]) as whole:
            small = ImageOps.contain(whole.convert("RGB"), (720, 640))
        page.append(f"<h2>{html.escape(photo['title'])}</h2><div class=art>{shown(small, round(small.width / 2))}</div>")
        for at in here:
            _, way, must_fail = at
            its = [d for d in drawings if (d["photo"], d["way"], bool(d.get("must_fail"))) == at]
            verdict = "<b class=yes>Passes</b>" if passed[at] else "<b class=no>Fails</b>"
            page.append(f"<h3>{'Must fail: made up to test the rule' if must_fail else WAYS[way]}. {verdict}</h3><div class=art>")
            page.append(enlarged([sprite_of(folder, drawing) for drawing in its]) + "</div>")
            if way == "together" and not must_fail:
                page.append("<p class=small>The same in 16 colors, today's limit for a sprite:</p><div class=art>"
                            f"{enlarged([sprite_of(folder, its[0], '-16')])}</div>")
            page.append("<ul>")
            for drawing in its:
                for person, score in sorted(people[drawing["id"]].items()):
                    missed = misses(score)
                    page.append(f"<li><b class={'no' if missed else 'yes'}>Person {person + 1} {'fails' if missed else 'passes'}.</b> "
                                f"{html.escape(score['words'])}{' Wrong: ' + ', '.join(missed) + '.' if missed else ''}</li>")
            page.append("</ul>")
            for drawing in its:
                if way == "together" and (seen := scores["counts"][drawing["id"]]) != len(drawing["people"]):
                    page.append(f"<p class=no>{seen} people drawn, not {len(drawing['people'])}.</p>")
            if not must_fail:
                page.append(f"<p class=small>${sum(d['cost'] for d in its):.3f}, {' + '.join(str(round(d['seconds'])) for d in its)} seconds.</p>")
    page += [f"<p>{html.escape(line)}</p>" for line in notes["end"]]
    (folder / "sheet.html").write_text('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
                                       f"<title>{html.escape(notes['title'])}</title><style>{STYLE}</style>{''.join(page)}</html>")


def self_test():
    refuses_repo(p, "--out")
    # Three people on one line, a shorter one apart and two that touch.
    raw, shirts = np.full((1024, 1536, 3), (255, 0, 255), np.uint8), ((200, 40, 40), (40, 160, 60), (40, 70, 200))
    for (left, tall), shirt in zip(((8, 68), (50, 76), (86, 76)), shirts):
        cells, solid = c.trainer_figure(tall)
        cells[24:, :30] = shirt
        y, x = 32 + (78 - tall) * BLOCK, left * BLOCK
        block = np.ones((BLOCK, BLOCK), np.uint8)
        big, mask = np.kron(cells, block[..., None]), np.kron(solid, block).astype(bool)
        raw[y:y + len(big), x:x + big.shape[1]][mask] = big[mask]
    assert len(figures(raw)[0]) == 2
    grey = np.full((200, 200, 3), 128, np.uint8)  # top rows of another color than the border as a whole
    grey[:8], grey[60:140, 80:120] = 255, (200, 0, 0)
    assert len(figures(grey)[0]) <= 2
    sprite = together(Image.fromarray(raw), 3)
    assert sprite.shape == (80, WIDE, 4) and c.CANVASES["trainer"].width == 80
    rows = np.flatnonzero(sprite[..., 3].any(axis=1))
    assert abs(rows[0] - 2) <= 1 and abs(rows[-1] - 77) <= 1, rows
    # One figure on a square and on a tall canvas stays where it was drawn, at its own height.
    for columns, tall in ((80, 80), (80, 120)):
        cells, solid = c.trainer_figure(tall - 4)
        page = np.full((tall * BLOCK + 64, columns * BLOCK + 64, 3), (255, 0, 255), np.uint8)
        block = np.ones((BLOCK, BLOCK), np.uint8)
        big, mask = np.kron(cells, block[..., None]), np.kron(solid, block).astype(bool)
        page[32 + 2 * BLOCK:][:len(big), 32 + 5 * BLOCK:][:, :big.shape[1]][mask] = big[mask]
        alone = together(Image.fromarray(page), 2, columns, tall)
        assert alone.shape == (tall, columns, 4) and c.CANVASES["trainer"].height == 80
        down, across = (np.flatnonzero(alone[..., 3].any(axis=axis)) for axis in (1, 0))
        assert abs(down[0] - 2) <= 1 and abs(down[-1] - (tall - 3)) <= 1 and abs(across[0] - 5) <= 1, (down, across)

    edges = cuts(sprite, 3)
    for shirt, a, b in zip(shirts, edges, edges[1:]):  # nobody is lost, and each keeps their own clothes
        part = sprite[40:70, a:b]
        near = [(np.abs(part[..., :3].astype(int) - other).max(axis=2) < 50)[part[..., 3] > 0].sum() for other in shirts]
        assert shirts[int(np.argmax(near))] == shirt and max(near) > 300, (shirt, near)
    short = np.flatnonzero(sprite[:, :edges[1] - 4, 3].any(axis=1))
    assert 66 <= len(short) <= 70, "the shorter one was stretched"

    good = dict.fromkeys(RULES, True) | {"small": 1, "words": "<b>red</b> shirt"}
    assert enlarged([sprite]).count("width:") == 1 and all(f"width:{at.shape[1] * times}px" in enlarged([at]) for at, times in ((np.full((9, 128, 4), 255, np.uint8), 2), (np.full((9, 50, 4), 255, np.uint8), 4)))
    assert not misses(good) and misses(good | {"small": 2}) and misses(good | {"hair": False}) == ["hair"]
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        for name in ("raw", "photos"):
            (folder / name).mkdir()
        Image.fromarray(raw).save(folder / "raw/a.png")
        alone = Image.fromarray(raw).crop((0, 0, 1024, 1024))
        ImageDraw.Draw(alone).rectangle((560, 0, 1024, 1024), fill=(255, 0, 255))
        alone.save(folder / "raw/b.png")
        Image.new("RGB", (300, 200)).save(folder / "photos/x.jpg")
        drawings = [{"id": "a", "photo": "x", "way": "together", "people": [0, 1, 2], "cost": 0.1, "seconds": 20},
                    {"id": "b", "photo": "x", "way": "each", "people": [0], "cost": 0.07, "seconds": 17},
                    {"id": "fake", "photo": "x", "way": "together", "people": [0, 1, 2], "must_fail": True}]
        photos = {"x": {"file": "x.jpg", "title": "Three", "boxes": [[0, 0, 100, 200], [100, 0, 200, 200], [200, 0, 300, 200]],
                        "people": [{"top": "red"}, {"top": "green"}, {"top": "blue"}]}}
        for name, value in (("drawings", drawings), ("photos", photos), ("notes", {"title": "t", "top": ["top"], "end": ["end"]})):
            (folder / f"{name}.json").write_text(json.dumps(value))
        finish_all(folder)
        assert sprite_of(folder, drawings[1]).shape == (80, 80, 4)
        low = sprite_of(folder, drawings[0], "-16")
        assert len(np.unique(low[low[..., 3] > 0], axis=0)) <= 16
        Image.fromarray(sprite).save(folder / "sprites/fake.png")
        blind(folder, seed=1)
        codes = read(folder, "codes.json")
        try:
            blind(folder)
        except SystemExit:
            assert read(folder, "codes.json") == codes
        else:
            raise AssertionError("the codes were dealt again")
        assert len(codes) == 7 == len(list((folder / "blind").iterdir()))
        of = {(at["drawing"], at["person"]): code for code, at in codes.items()}
        scores = {code: good for code in codes} | {"counts": {"a": 3, "fake": 3}} | {of["fake", 1]: good | {"clothes": False}}
        _, passed = judged(drawings, codes, scores)
        assert passed == {("x", "together", False): True, ("x", "each", False): True, ("x", "together", True): False}
        assert not judged(drawings, codes, scores | {"counts": {"a": 2, "fake": 3}})[1]["x", "together", False], "a wrong count passed"
        (folder / "scores.json").write_text(json.dumps(scores))
        sheet(folder)
        page = (folder / "sheet.html").read_text()
        assert page.count(">Fails<") == 1 and page.count(">Passes<") == 2 and "&lt;b&gt;red" in page and "http" not in page
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--out", type=outside_repo)
    p.add_argument("--step", choices=("finish", "blind", "sheet"))
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    elif not (args.out and args.step):
        p.error("--out and --step are required")
    else:
        {"finish": finish_all, "blind": blind, "sheet": sheet}[args.step](args.out)
