# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==13.0.0", "numpy==2.5.5", "scipy==1.18.1"]
# ///
"""The results sheet for family photos, where people hold and cover each other: raw drawing beside cleaned sprite. No model calls.

  uv run family_sheet.py --out DIR --step finish
      cleans DIR/raw/*.png into DIR/sprites/, and once more with ROOMIER rows and columns of canvas as *-roomy.png
  uv run family_sheet.py --out DIR --step sheet
      writes DIR/sheet.html from the scores, for a screen 390 px wide
  uv run family_sheet.py --self-test

DIR/drawings.json, DIR/photos/ and DIR/notes.json are as in group_sheet.py, with "file" and "title" in each drawing. A drawing
with "scored": false is shown without a verdict.
DIR/scores.json holds, per sprite (the drawing's id, or that and "-roomy"): each of RULES as true or false, small (per
person, how many small things are wrong), words, broke (what cleanup broke) and children (who, rows, head and face, which says
whether it reads).
"""
import argparse, html, json, tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

import clean as c
import group_sheet as g
from folders import outside_repo, refuses_repo

ROOMIER = 16  # the model draws smaller blocks than asked, so a figure can have more rows than its canvas
HALF = g.ROOM // 2 - 3
RULES = {"count": "the number of people, or who is a child", "arrangement": "who holds whom, or who stands in front",
         "looks": "hair, clothes or skin", "limbs": "arms and legs", "faces": "a face"}


def finish(folder):
    g.finish_all(folder)
    for drawing in g.read(folder, "drawings.json"):
        if not drawing.get("must_fail"):
            columns, rows = drawing.get("canvas", (g.WIDE, g.TALL))
            with Image.open(folder / "raw" / f"{drawing['id']}.png") as image:
                sprite = g.together(image, len(drawing["people"]), columns + ROOMIER, rows + ROOMIER)
            Image.fromarray(sprite).save(folder / "sprites" / f"{drawing['id']}-roomy.png")


def misses(score):
    """What a sprite fails on. Each person may have one small thing wrong, such as the shoes."""
    return [said for rule, said in RULES.items() if not score[rule]] + (["more than one small thing on a person"] if max(score["small"]) > 1 else [])


def drawn(image):
    """The raw picture without the background around the family, which stays between them."""
    ys, xs = np.where(np.any(g.figures(np.asarray(image.convert("RGB")))[0], axis=0))
    return image.convert("RGB").crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))


def told(score, verdict):
    """The words on one sprite."""
    missed = misses(score)
    page = [f"<p><b class={'no' if missed else 'yes'}>{'Fails: ' + ', '.join(missed) if missed else 'Passes'}.</b></p>"] if verdict else []
    page.append(f"<p>{html.escape(score['words'])}</p>")
    if score.get("broke"):
        page.append(f"<p>Cleanup: {html.escape(score['broke'])}</p>")
    rows = "".join(f"<li>{html.escape(child['who'])}: {child['rows']} rows, head {child['head']}. "
                   f"<b class={'yes' if child['face'] else 'no'}>Face {'reads' if child['face'] else 'does not read'}.</b></li>" for child in score.get("children", ()))
    return "".join(page) + (f"<ul>{rows}</ul>" if rows else "")


def sheet(folder):
    drawings, scores, notes = (g.read(folder, f"{name}.json") for name in ("drawings", "scores", "notes"))
    page = [f"<h1>{html.escape(notes['title'])}</h1>", *(f"<p>{html.escape(line)}</p>" for line in notes["top"])]
    for drawing in drawings:
        verdict, sprite = drawing.get("scored", True), g.sprite_of(folder, drawing)
        page.append(f"<h2>{html.escape(drawing['title'])}</h2>")
        if drawing.get("must_fail"):
            page.append(f"<div class=art>{g.enlarged([sprite])}</div>{told(scores[drawing['id']], verdict)}")
            continue
        with Image.open(folder / "photos" / drawing["file"]) as photo, Image.open(folder / "raw" / f"{drawing['id']}.png") as raw:
            small, family = ImageOps.contain(ImageOps.exif_transpose(photo).convert("RGB"), (720, 560)), drawn(raw)
        family.thumbnail((2 * HALF, 1000))
        art = Image.fromarray(c.crop(sprite))
        page.append(f"<div class=art>{g.shown(small, round(small.width / 2))}</div><h3>Raw, then cleaned</h3>"
                    f"<div class=art>{g.shown(family, HALF)}{g.shown(art, HALF)}</div>"
                    f"<h3>Cleaned, enlarged</h3><div class=art>{g.enlarged([sprite])}</div>{told(scores[drawing['id']], verdict)}")
        if roomy := scores.get(f"{drawing['id']}-roomy"):
            page.append(f"<h3>With every drawn block kept</h3><div class=art>{g.enlarged([g.sprite_of(folder, drawing, '-roomy')])}</div>{told(roomy, verdict)}")
        page.append(f"<p class=small>${drawing['cost']:.3f}, {drawing['seconds']:.0f} seconds.</p>")
    page += [f"<p>{html.escape(line)}</p>" for line in notes["end"]]
    (folder / "sheet.html").write_text('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
                                       f"<title>{html.escape(notes['title'])}</title><style>{g.STYLE}</style>{''.join(page)}</html>")


def self_test():
    refuses_repo(p, "--out")
    good = dict.fromkeys(RULES, True) | {"small": [1, 1], "words": "<b>red</b>", "broke": "an eye",
                                         "children": [{"who": "girl", "rows": 40, "head": 15, "face": False}]}
    assert not misses(good) and misses(good | {"small": [0, 2]}) and misses(good | {"arrangement": False}) == [RULES["arrangement"]]
    # 90 rows, drawn in blocks smaller than the 12 pixels asked for.
    cells, solid = c.trainer_figure(90)
    block = np.ones((11, 11), np.uint8)
    raw = np.full((1024, 1024, 3), (0, 255, 0), np.uint8)
    big, mask = np.kron(cells, block[..., None]), np.kron(solid, block).astype(bool)
    raw[20:20 + len(big), 300:300 + big.shape[1]][mask] = big[mask]
    assert drawn(Image.fromarray(raw)).size == (396, 990)
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        for name in ("raw", "photos"):
            (folder / name).mkdir()
        Image.fromarray(raw).save(folder / "raw/a.png")
        turned = Image.Exif()
        turned[0x0112] = 6  # a phone held upright
        Image.new("RGB", (300, 200)).save(folder / "photos/x.jpg", exif=turned)
        one = {"id": "a", "way": "together", "people": [0, 1], "canvas": [80, 80], "file": "x.jpg", "title": "Two", "cost": 0.1, "seconds": 20}
        drawings = [one, {"id": "fake", "people": [0, 1], "title": "Must fail", "must_fail": True}]
        scores = {"a": good, "a-roomy": good, "fake": good | {"arrangement": False}}
        for name, value in (("drawings", drawings), ("scores", scores), ("notes", {"title": "t", "top": ["top"], "end": ["end"]})):
            (folder / f"{name}.json").write_text(json.dumps(value))
        finish(folder)
        tall = {colors: len(c.crop(g.sprite_of(folder, one, colors))) for colors in ("", "-roomy")}
        assert tall[""] <= 80 and abs(tall["-roomy"] - 90) <= 1, tall
        Image.fromarray(g.sprite_of(folder, one)).save(folder / "sprites/fake.png")
        sheet(folder)
        page = (folder / "sheet.html").read_text()
        assert "width:186px" in page, "the photo lies on its side"
        assert page.count(">Passes.<") == 2 and page.count(">Fails: ") == 1 and "&lt;b&gt;red" in page and "http" not in page
        (folder / "drawings.json").write_text(json.dumps([one | {"scored": False}]))
        sheet(folder)
        assert "Passes" not in (folder / "sheet.html").read_text()
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--out", type=outside_repo)
    p.add_argument("--step", choices=("finish", "sheet"))
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    elif not (args.out and args.step):
        p.error("--out and --step are required")
    else:
        {"finish": finish, "sheet": sheet}[args.step](args.out)
