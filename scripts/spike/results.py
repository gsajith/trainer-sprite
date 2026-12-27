# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy"]
# ///
"""Judge the sprites without model names, then build the results table.

  uv run results.py --run DIR --cleaned NAME --blind
      writes DIR/NAME/blind/<type>-<page>.png, each raw figure beside its sprite in shuffled order,
      with rulers, key.json and an empty verdicts.csv. blind/zoom/<id>.png has each sprite larger, with
      every row and column numbered. Fill in the verdicts before opening key.json.
  uv run results.py --run DIR --cleaned NAME
      joins calls.jsonl, checks.json and the verdicts into DIR/results.csv and prints the pass
      counts per rule, how many heads high the figures are and the cost per model
  uv run results.py --run DIR --cleaned NAME --before OLD
      also prints the same counts beside those of the earlier run in OLD, from its results.csv, and
      the difference, unless the choice of block estimate alone could make it
  uv run results.py --run DIR --cleaned NAME --beside OLD --beside OLDER --models a,b
      puts the models of earlier runs in the same tables, from their results.csv, in the order of
      --models. Names are without the maker. A model in several runs is taken from the first one
  uv run results.py --self-test

DIR holds calls.jsonl, raw/ and heads.csv. NAME is the folder in it that clean.py wrote.

heads.csv has the example sprites: figure (trainer-01 and so on) and chin, the lower edge of the
face as a share of the figure's height. The head starts at the top of the hair or hat.

verdicts.csv has one row per picture. The VERDICTS and ADDED columns, raw_pupils and pose_copied take
yes, no or unsure. Unsure counts as the bad answer, and the tables list it by name. The rest:
  raw_chin    the chin in the raw figure, in percent of its height
  chin_row    first row of the cleaned sprite below the face
  left_pupil, right_pupil, item
              boxes in the cleaned sprite, "column row width height", empty when there is none
  block       size in pixels of one drawn block in the raw picture, seen by eye. Only needed for the
              pictures blocks.py lists. The size counted is the outline's own size within 10% of it,
              so marking a picture twice gives the same rows. If the outline has none there, block counts
  finer       yes when parts of the figure use smaller blocks than the outline
  tones       most tones in one color region, empty when they can't be counted
  pose_copied yes when a trainer holds one arm out forward like the mannequin and the person in the
              photo doesn't. Empty for overworld sprites. Counted, but no rule depends on it
"""
import argparse, contextlib, csv, io, json, math, random, shutil, tempfile
from pathlib import Path
from statistics import median

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from blocks import best, largest, picture_gaps
from folders import outside_repo, refuses_repo
from shade import COLORS

# chin_row is one row below the chin that chin.md defines.
KINDS = {"trainer": 80, "overworld": 32}
HEADS = {"trainer": (3.4, 4.4), "overworld": (1.6, 2.1)}  # fewest and most heads high that pass
DRAWN = {"trainer": (70, 84), "overworld": (26, 33)}  # fewest and most rows in the raw picture
SYMMETRY = 0.9
DARK = 90  # brightest a pupil may be, 0 to 255
# "Two eyes" counts two separate eyes, two lenses, or a one-piece visor that spans the face.
VERDICTS = ["background_removed", "one_person", "whole_body", "raw_two_eyes", "two_eyes"]
ADDED = ["no_symbol"]  # judged since issue #38; a verdicts.csv from before has no such column
MARKS = ["raw_chin", "chin_row", "raw_pupils", "left_pupil", "right_pupil", "item", "block", "finer", "tones", "pose_copied", "note"]
BASIC = ["right_height", "right_ratio", "right_colors", "background_removed", "one_person", "whole_body", "two_eyes"]
RULES = {"trainer": ["right_heads", "right_grid", "no_symbol", "basic"],
         "overworld": ["right_heads", "right_symmetry", "right_pupils", "right_grid", "no_symbol", "basic"]}
NAMES = {"right_raw_heads": "Heads high, raw", "right_heads": "Heads high, cleaned", "right_symmetry": "Symmetry",
         "raw_pupils": "Pupils, raw", "right_pupils": "Pupils, cleaned", "right_grid": "Drawn grid",
         "no_symbol": "No symbol or logo", "basic": "Issue #32 rules", "passes": "All rules",
         "pose_copied": "Pose copied"}
TILE, GAP, HEAD, ACROSS = 640, 60, 34, 2  # 640 is 8 times 80 and 20 times 32
GREY = (128, 128, 128)
CELL = {"trainer": 18, "overworld": 45}  # screen pixels per sprite pixel in the numbered zoom
EDGE = 24  # room for its numbers
NEAR = 0.1  # how far a size may be from the block marked by eye
# The columns that hold what a rule says with the other block estimate.
OTHER = {"right_grid": "other_grid", "passes": "other_passes"}


def rulers(pen, x, y, percent, scale, font):
    """Percent of the raw figure's height on its left, rows and columns of the sprite around it."""
    for q in range(0, 101, 2):
        pen.line((x - 12, y + q * percent, x - 2, y + q * percent), fill="yellow")
        if q % 10 == 0:
            pen.text((x - 36, y + q * percent - 7), str(q), fill="yellow", font=font)
    x += TILE + GAP
    for n in range(TILE // scale):
        pen.line((x + n * scale, y - 6, x + n * scale, y), fill="white")
        pen.line((x - 6, y + n * scale, x, y + n * scale), fill="white")
        if n % (2 if scale > 10 else 5) == 0:
            pen.text((x + n * scale, y - 20), str(n), fill="white", font=font)
            pen.text((x - 26, y + n * scale), str(n), fill="white", font=font)


def zoom(sprite, cell):
    """The sprite with a line between all pixels, stronger every fifth, and each row and column numbered."""
    size = sprite.width * cell
    im = Image.new("RGB", (size + 2 * EDGE, size + 2 * EDGE), GREY)
    big = sprite.resize((size, size), Image.Resampling.NEAREST)
    im.paste(big, (EDGE, EDGE), big)
    pen, font = ImageDraw.Draw(im), ImageFont.load_default(11)
    for n in range(sprite.width + 1):
        at, color = EDGE + n * cell, (255, 255, 0) if n % 5 == 0 else (100, 100, 100)
        pen.line((at, EDGE, at, EDGE + size), fill=color)
        pen.line((EDGE, at, EDGE + size, at), fill=color)
        if n < sprite.width:
            for side in (EDGE // 2, EDGE * 3 // 2 + size):
                pen.text((at + cell // 2, side), str(n), fill="white", font=font, anchor="mm")
                pen.text((side, at + cell // 2), str(n), fill="white", font=font, anchor="mm")
    return im


def blind(run, cleaned):
    out = cleaned / "blind"
    checks = json.loads((cleaned / "checks.json").read_text())
    if out.exists():
        raise SystemExit(f"{out} exists. Move it away first: a new shuffle would not match its verdicts.")
    outside_repo(out)  # --cleaned can lead out of --run
    (out / "zoom").mkdir(parents=True)
    key, font, small = {}, ImageFont.load_default(24), ImageFont.load_default(13)
    for kind, side in KINDS.items():
        stems = sorted(f.stem for f in cleaned.glob(f"*_{kind}_*.png"))
        random.shuffle(stems)
        items = [(f"{kind[0].upper()}{i:02}", stem) for i, stem in enumerate(stems, 1)]
        key |= dict(items)
        for page in range(0, len(items), 2 * ACROSS):
            im = Image.new("RGB", (GAP + 2 * ACROSS * (TILE + GAP), 2 * (TILE + HEAD + GAP)), GREY)
            pen = ImageDraw.Draw(im)
            for i, (code, stem) in enumerate(items[page:page + 2 * ACROSS]):
                x, y = GAP + i % ACROSS * 2 * (TILE + GAP), HEAD + i // ACROSS * (TILE + HEAD + GAP)
                pen.text((x - GAP + 4, y - HEAD), code, fill="white", font=font)
                # The figure alone: the rest of the picture can give the model away.
                raw = Image.open(run / "raw" / f"{stem}.png").convert("RGB").crop(checks[stem]["raw_box"])
                scale = TILE / max(raw.size)
                im.paste(raw.resize((round(raw.width * scale), round(raw.height * scale)), Image.Resampling.LANCZOS), (x, y))
                rulers(pen, x, y, raw.height * scale / 100, TILE // side, small)
                sprite = Image.open(cleaned / f"{stem}.png").convert("RGBA")
                zoom(sprite, CELL[kind]).save(out / "zoom" / f"{code}.png")
                sprite = sprite.resize((TILE, TILE), Image.Resampling.NEAREST)
                im.paste(sprite, (x + TILE + GAP, y), sprite)
            im.save(out / f"{kind}-{page // (2 * ACROSS) + 1}.png")
    (out / "key.json").write_text(json.dumps(key, indent=1))
    with (out / "verdicts.csv").open("w", newline="") as f:
        csv.writer(f).writerows([["id", *VERDICTS, *ADDED, *MARKS], *([code] for code in key)])


def boxes(text):
    return tuple(int(v) for v in text.split()) if text else None


def head_centres(figure, chin_row):
    """Middle of the head's silhouette, in half columns: the median of the rows above the chin.

    A median halfway between two half columns fits both, so both come back.
    """
    twice = 2 * median((xs[0] + xs[-1]) / 2 for xs in map(np.flatnonzero, figure[:chin_row]) if len(xs))
    return [math.floor(twice) / 2, math.ceil(twice) / 2]


def symmetry(figure, chin_row, centre, item):
    """Share of body pixels whose mirror image is also body. A carried item and its mirror don't count."""
    body = figure.copy()
    body[:chin_row] = False
    carried = np.zeros_like(body)
    if item:
        x, y, w, h = item
        carried[y:y + h, x:x + w] = True
    ys, xs = np.where(body)
    other = np.round(2 * centre - xs).astype(int)
    inside = (other >= 0) & (other < body.shape[1])
    other = np.clip(other, 0, body.shape[1] - 1)
    counts = ~carried[ys, xs] & ~(inside & carried[ys, other])
    return float((inside & body[ys, other])[counts].mean())


def pupils(sprite, left, right, centre):
    """Two dark blocks of 1x2 or 2x2 at the same row and the same distance from the centre column."""
    if not (left and right):
        return False
    dark = all(sprite[y:y + h, x:x + w, :3].mean(axis=2).max() < DARK for x, y, w, h in (left, right))
    middles = [x + (w - 1) / 2 for x, _, w, _ in (left, right)]
    return bool(dark and left[1:] == right[1:] and left[2] in (1, 2) and left[3] == 2
                and centre - middles[0] == middles[1] - centre)


def within(value, limits):
    return limits[0] <= round(value, 1) <= limits[1]


def block_size(sizes, mark):
    """The estimate's size near the mark, or the one it takes when nothing is marked. None when it has neither."""
    if not mark:
        return largest(sizes) if sizes else None
    close = [size for size, _ in sizes if abs(size / mark - 1) <= NEAR]
    return min(close, key=lambda size: abs(size - mark)) if close else None


def measure(kind, check, verdict, sprite, sizes):
    """The rules of issue #34, from the marks and the cleaned sprite."""
    figure, chin = sprite[..., 3] > 0, int(verdict["chin_row"])
    top, bottom = np.flatnonzero(figure.any(axis=1))[[0, -1]]
    raw_heads, heads = 100 / float(verdict["raw_chin"]), (bottom + 1 - top) / (chin - top)
    left, top_row, right, bottom_row = check["raw_box"]
    # Every picture is counted by its outline. The whole figure only shows how much that choice decides.
    mark = float(verdict["block"] or 0)
    outline, figure_size = (block_size(s, mark) for s in sizes)
    block = outline or mark
    if not block:
        raise SystemExit(f"the outline of {verdict['id']} has no steps to measure: mark its block by eye")
    drawn, other = (round((bottom_row - top_row) / size) for size in (block, figure_size or block))
    row = {"raw_heads": round(raw_heads, 2), "right_raw_heads": within(raw_heads, HEADS[kind]),
           "heads": round(heads, 2), "right_heads": within(heads, HEADS[kind]),
           "block": round(block, 2), "block_from": "outline" if outline else "mark",
           "drawn_rows": drawn, "right_grid": within(drawn, DRAWN[kind]),
           "other_rows": other, "other_grid": within(other, DRAWN[kind]),
           "finer": verdict["finer"], "tones": verdict["tones"]}
    if kind == "overworld":
        item = boxes(verdict["item"])
        # Between two centres that fit the head equally well, take the one the body mirrors best about.
        share, centre = max((symmetry(figure, chin, c, item), c) for c in head_centres(figure, chin))
        # With the background still there, or a second figure, the silhouette isn't one body.
        clear = verdict["background_removed"] == verdict["one_person"] == "yes"
        share = share if clear else None
        row |= {"centre": centre, "symmetry": share and round(share, 3),
                "right_symmetry": clear and share >= SYMMETRY, "raw_pupils": verdict["raw_pupils"] == "yes",
                "right_pupils": pupils(sprite, boxes(verdict["left_pupil"]), boxes(verdict["right_pupil"]), centre)}
    return row


def passing(row):
    return row["status"] == 200 and all(row[k] for k in RULES[row["type"]] if k in row or k not in ADDED)


def join(calls, checks, key, verdicts, sprite, sizes):
    """One row per image call. A call that returned no picture counts as a failed sprite."""
    judged = {key[v["id"]]: v for v in verdicts}
    rows = []
    for c in calls:
        if c["type"] not in KINDS:  # trait lists and probes
            continue
        stem = f"{c['photo']}_{c['model'].split('/')[1]}_{c['type']}_{c['try']}"
        row = {k: c[k] for k in ("model", "type", "photo", "try", "prompt", "returned", "cost_usd", "seconds", "status")}
        if c["status"] == 200:
            check, verdict = checks[stem], judged[stem]
            judged_by_eye = VERDICTS + [k for k in ADDED if k in verdict]
            if any(verdict[k] not in ("yes", "no", "unsure") for k in judged_by_eye):
                raise SystemExit(f"verdict missing for {verdict['id']}")
            row |= {"ratio_error": check["ratio_error"], "width": check["figure"][0], "rows": check["figure"][1],
                    "colors": check["colors"], "right_height": check["right_height"],
                    "right_ratio": check["right_ratio"], "right_colors": check["colors"] <= COLORS[c["type"]],
                    **{k: verdict[k] == "yes" for k in judged_by_eye},
                    **measure(c["type"], check, verdict, sprite(stem), sizes(stem)), "note": verdict["note"]}
            if c["type"] == "trainer" and "pose_copied" in verdict:  # not in a verdicts.csv from before issue #53
                if verdict["pose_copied"] not in ("yes", "no", "unsure"):
                    raise SystemExit(f"pose_copied missing for {verdict['id']}")
                row["pose_copied"] = verdict["pose_copied"] != "no"
            row["unsure"] = " ".join(k for k, v in verdict.items() if v == "unsure")
            row["basic"] = all(row[k] for k in BASIC)
            row["other_passes"] = passing(row | {"right_grid": row["other_grid"]})
        row["passes"] = passing(row)
        rows.append(row)
    return sorted(rows, key=lambda r: (r["type"], r["photo"], r["model"], r["try"]))


def read_results(path):
    """The rows of an earlier results.csv, with the types join() gives them."""
    with path.open() as f:
        rows = [{k: {"True": True, "False": False}.get(v, v) for k, v in r.items() if v != ""} for r in csv.DictReader(f)]
    for r in rows:
        r |= {k: float(r[k]) for k in ("raw_heads", "heads", "cost_usd", "seconds") if k in r}
        r |= {k: int(r[k]) for k in ("drawn_rows", "status") if k in r and r[k].isdigit()}
    return rows


def add_runs(rows, runs):
    """rows and those of earlier runs. A model's sprites of one type all come from the first run that has any."""
    for run in runs:
        have = {(r["type"], r["model"]) for r in rows}
        rows = rows + [r for r in read_results(run / "results.csv") if (r["type"], r["model"]) not in have]
    return rows


def flips(rows, rule):
    """How many sprites pass or fail this rule only by the choice of block estimate."""
    return sum(str(r[rule]) != str(r[OTHER[rule]]) for r in rows if r.get(OTHER[rule]) not in (None, ""))


def one_estimate(rows):
    """Some sprite was measured before there were two estimates, so its flips aren't known."""
    return any(str(r["status"]) == "200" and r.get("other_grid") in (None, "") for r in rows)


def notes(rows, models):
    """What to know before comparing the counts in a table."""
    own = {m: [r for r in rows if r["model"].split("/")[1] == m] for m in models}
    lines = [f"Pass or fail only by the choice of block estimate: {flips(rows, 'right_grid')} of {len(rows)} on the drawn grid, "
             f"{flips(rows, 'passes')} on all rules. Per model, grid and all rules: "
             + ", ".join(f"{m} " + ("not known" if one_estimate(o) else f"{flips(o, 'right_grid')} and {flips(o, 'passes')}")
                         for m, o in own.items() if o)
             + ". Two models whose counts are no further apart than their numbers here added up do not differ."]
    name = "{photo}_{0}_{type}_{try}".format
    for title, field, says in (("Unsure, counted against the sprite", "unsure", lambda r: ": " + r["unsure"].replace(" ", ", ")),
                               ("Block marked by eye, because the outline has no size near it", "block_from", lambda r: "")):
        named = [name(r["model"].split("/")[1], **r) + says(r) for r in rows if r.get(field) not in (None, "", "outline")]
        lines += [f"{title}: {'; '.join(named)}"] if named else []
    return lines


def tables(rows, chins, calls, models=None):
    models = models or sorted({r["model"].split("/")[1] for r in rows})
    for kind in KINDS:
        mine = [r for r in rows if r["type"] == kind]
        if not mine:
            continue
        shown = [k for k in NAMES if any(k in r for r in mine)]
        examples = [1 / v for figure, v in chins.items() if figure.startswith(kind)]
        print(f"\n{kind.capitalize()}. Example sprites: {min(examples):.1f} to {max(examples):.1f} heads high, median {median(examples):.1f}.\n")
        print("| Model | " + " | ".join(NAMES[k] for k in shown) + " | Median heads, raw and cleaned | Drawn rows | Cost per image | Median seconds | Cost per passing sprite |")
        print("|---" * (len(shown) + 6) + "|")
        for m in models:
            own = [r for r in mine if r["model"].split("/")[1] == m]
            drawn = [r for r in own if r["status"] == 200]
            if not drawn:
                print(f"| {m} |" + (" no picture |" if own else " no results |") + " |" * (len(shown) + 4))
                continue
            cost, passed = sum(r.get("cost_usd") or 0 for r in own), sum(r["passes"] for r in own)
            print(f"| {m} | " + " | ".join(f"{sum(bool(r.get(k)) for r in own)} of {len(own)}" for k in shown)
                  + f" | {median(r['raw_heads'] for r in drawn):.1f}, {median(r['heads'] for r in drawn):.1f}"
                  + f" | {min(r['drawn_rows'] for r in drawn)} to {max(r['drawn_rows'] for r in drawn)}"
                  + f" | ${cost / len(own):.4f} | {median(r['seconds'] for r in own):.1f}"
                  + f" | {f'${cost / passed:.3f}' if passed else 'none passed'} |")
        print("", *notes([r for r in mine if r["model"].split("/")[1] in models], models), sep="\n")
    total = sum(c["cost_usd"] or 0 for c in calls)
    probes = [c["cost_usd"] or 0 for c in calls if c["type"] == "probe"]
    print(f"\nTotal measured: ${total:.4f}, of which {len(probes)} probes ${sum(probes):.4f}")


def against(rows, before):
    """Each model's counts beside those of an earlier run, whose rows come from a CSV and are text.

    A difference the choice of block estimate could make on its own is not reported as one.
    """
    def count(own, rule):
        judged = [str(r[rule]) for r in own if r.get(rule) not in (None, "")]
        return f"{judged.count('True')} of {len(own)}" if judged else "not judged"

    def difference(old, new, rule):
        if any(all(r.get(rule) in (None, "") for r in own) for own in (old, new)):
            return ""
        if len(old) != len(new):
            return "not the same number of sprites"
        if rule in OTHER and (one_estimate(old) or one_estimate(new)):
            return "not known, one run has a single block estimate"
        more = sum(str(r[rule]) == "True" for r in new if rule in r) - sum(str(r[rule]) == "True" for r in old if rule in r)
        noise = flips(old, rule) + flips(new, rule) if rule in OTHER else 0
        return f"none, the block estimate alone decides {noise}" if noise and abs(more) <= noise else f"{more:+}" if more else "none"

    def middle(own, field):
        return f"{median(float(r[field]) for r in own if r.get(field)):g}"

    lines = []
    for kind, model in sorted({(r["type"], r["model"]) for r in rows}):
        new, old = ([r for r in run if (r["type"], r["model"]) == (kind, model)] for run in (rows, before))
        if not old:
            continue
        lines += ["", f"{model}, {kind}", "", f"| | {old[0]['prompt']} | {new[0]['prompt']} | Difference |", "|---|---|---|---|"]
        lines += [f"| {name} | {count(old, k)} | {count(new, k)} | {difference(old, new, k)} |" for k, name in NAMES.items() if any(k in r for r in new)]
        lines += [f"| {name} | {middle(old, k)} | {middle(new, k)} | |"
                  for k, name in {"raw_heads": "Median heads, raw", "drawn_rows": "Median drawn rows"}.items()]
    return lines


def self_test():
    refuses_repo(p, "--run")
    call = {"model": "a/m", "photo": "01", "try": 1, "prompt": "p", "returned": "", "cost_usd": 0.01, "seconds": 1, "status": 200}
    good = {"ratio_error": 0.01, "figure": [10, 28], "colors": 15, "right_height": True, "right_ratio": True,
            "raw_box": [0, 0, 300, 840]}
    marks = dict.fromkeys(VERDICTS + ADDED, "yes") | {"raw_chin": "50", "chin_row": "16", "raw_pupils": "yes", "item": "", "block": "30",
             "left_pupil": "13 8 1 2", "right_pupil": "18 8 1 2", "finer": "no", "tones": "3", "note": ""}
    sprite = np.zeros((32, 32, 4), np.uint8)
    sprite[2:30, 11:21] = 200, 150, 120, 255  # 28 rows, columns 11 to 20, so the centre is 15.5
    sprite[8:10, [13, 18]] = 20, 20, 20, 255

    def result(check={}, picture=sprite, kind="overworld", status=200, sizes=([], []), **marked):
        return join([call | {"type": kind, "status": status}], {f"01_m_{kind}_1": good | check}, {"X01": f"01_m_{kind}_1"},
                    [{"id": "X01"} | marks | marked], lambda stem: picture, lambda stem: sizes)[0]

    assert result()["passes"], result()
    assert not result(status="no-image")["passes"]
    assert not any(result(check=c)["passes"] for c in ({"right_height": False}, {"colors": 16}, {"right_ratio": False}))
    assert not any(result(**{k: "no"})["passes"] for k in VERDICTS if k != "raw_two_eyes")
    assert not result(no_symbol="no")["passes"]
    marks.pop("no_symbol")  # an older verdicts.csv
    assert result()["passes"] and "no_symbol" not in result()
    marks["no_symbol"] = "yes"
    try:
        result(whole_body="")
        raise AssertionError("an empty verdict was accepted")
    except SystemExit:
        pass

    # Unsure fails the sprite and is named under the table.
    doubt = result(whole_body="unsure", no_symbol="unsure")
    assert not doubt["passes"] and not doubt["whole_body"] and doubt["unsure"] == "whole_body no_symbol", doubt
    assert not result(raw_pupils="unsure")["raw_pupils"]
    with contextlib.redirect_stdout(io.StringIO()) as out:
        tables([result(), doubt], {"overworld-01": 0.5}, [])
    assert "Unsure, counted against the sprite: 01_m_overworld_1: whole_body, no_symbol\n" in out.getvalue(), out.getvalue()

    # The figure is 840 pixels tall. The outline's size counts, whatever a mark near it says.
    outline, whole = [(30.0, 0.9), (15.0, 0.8)], [(28.0, 0.9)]
    for mark in ("", "28.5", "31"):
        row = result(sizes=(outline, whole), block=mark)
        assert (row["drawn_rows"], row["other_rows"], row["block_from"]) == (28, 30, "outline"), (mark, row)
    assert result(sizes=([(15.0, 0.9), (30.0, 0.5)], whole), block="29")["drawn_rows"] == 28, "the mark picks 30 over its half"
    alone = result(sizes=([(15.0, 0.9)], whole), block="29")
    assert (alone["drawn_rows"], alone["block_from"]) == (29, "mark")
    assert "by eye, because the outline has no size near it: 01_m_overworld_1" in notes([alone], ["m"])[-1]
    try:
        result(block="")
        raise AssertionError("a picture without any block size was accepted")
    except SystemExit:
        pass

    # 28 rows pass and 35 don't, so this sprite passes only by the choice of estimate.
    split, sure, fails = (result(sizes=([(a, 1.0)], [(b, 1.0)]), block="") for a, b in ((30.0, 24.0), (30.0, 30.0), (20.0, 20.0)))
    assert split["passes"] and split["other_grid"] is split["other_passes"] is False
    with contextlib.redirect_stdout(io.StringIO()) as out:
        tables([split, sure], {"overworld-01": 0.5}, [])
    assert "1 of 2 on the drawn grid, 1 on all rules. Per model, grid and all rules: m 1 and 1." in out.getvalue(), out.getvalue()

    def drawn_grid(old, new):
        return next(line for line in against(new, [{k: str(v) for k, v in r.items()} for r in old]) if "Drawn grid" in line)

    assert drawn_grid([fails, sure], [split, sure]) == "| Drawn grid | 1 of 2 | 2 of 2 | none, the block estimate alone decides 1 |"
    assert drawn_grid([split, fails, fails], [sure] * 3).endswith("| +2 |"), "a difference larger than the flips is one"
    assert drawn_grid([sure, sure], [fails, sure]).endswith("| -1 |") and drawn_grid([sure], [sure]).endswith("| none |")
    before = {k: v for k, v in sure.items() if k not in OTHER.values()}  # a results.csv from before
    assert "not known" in drawn_grid([before], [sure]) and "m not known" in notes([before], ["m"])[0]
    assert drawn_grid([sure], [sure, sure]).endswith("| not the same number of sprites |")

    # The blind sheets come with a zoom per sprite, under its id and not its model.
    with tempfile.TemporaryDirectory() as tmp:
        run = Path(tmp)
        for folder in ("raw", "cleaned"):
            (run / folder).mkdir()
        Image.new("RGB", (300, 840), "magenta").save(run / "raw/01_m_overworld_1.png")
        Image.fromarray(sprite).save(run / "cleaned/01_m_overworld_1.png")
        (run / "cleaned/checks.json").write_text(json.dumps({"01_m_overworld_1": good}))
        (run / "repo/.git").mkdir(parents=True)
        shutil.copytree(run / "cleaned", run / "repo/sprites")
        try:
            blind(run, run / "repo/sprites")
            raise AssertionError("wrote blind sheets inside a repo")
        except argparse.ArgumentTypeError:
            assert not (run / "repo/sprites/blind").exists()
        blind(run, run / "cleaned")
        assert [f.name for f in (run / "cleaned/blind/zoom").iterdir()] == ["O01.png"]
        page, cell = Image.open(run / "cleaned/blind/zoom/O01.png"), CELL["overworld"]
        assert page.size == (32 * cell + 2 * EDGE,) * 2
        for x, y, color in ((13, 8, (20, 20, 20)), (13, 10, (200, 150, 120)), (0, 0, GREY)):
            assert page.getpixel((EDGE + x * cell + 5, EDGE + y * cell + 5)) == color, (x, y)
        for n in range(32):  # a number beside every row and above every column, on both sides
            at = EDGE + n * cell
            for near in (0, EDGE + 32 * cell + 1):
                for box in ((near, at + 1, near + EDGE - 1, at + cell), (at + 1, near, at + cell, near + EDGE - 1)):
                    assert len(page.crop(box).getcolors()) > 1, f"no number for {n}"

    # Pose copied is counted for trainers and fails nothing.
    posed = {"kind": "trainer", "chin_row": "9", "block": "11"}
    assert "pose_copied" not in result(**posed) and "pose_copied" not in result(pose_copied="")
    copied, own = (result(**posed, pose_copied=v) for v in ("yes", "no"))
    assert copied["pose_copied"] and copied["passes"] and not own["pose_copied"] and own["passes"]
    assert result(**posed, pose_copied="unsure")["pose_copied"], "unsure counts as copied"
    try:
        result(**posed, pose_copied="")
        raise AssertionError("a trainer without a pose_copied mark was accepted")
    except SystemExit:
        pass
    with contextlib.redirect_stdout(io.StringIO()) as out:
        tables([copied, own], {"trainer-01": 0.25}, [])
    assert "| All rules | Pose copied |" in out.getvalue() and "| 2 of 2 | 1 of 2 |" in out.getvalue(), out.getvalue()

    new = [result(), result(no_symbol="no")]
    old = [{k: str(v) for k, v in result(chin_row="10").items() if k != "no_symbol"} | {"prompt": "o"}]
    table = against(new, old)
    assert "| Heads high, cleaned | 0 of 1 | 2 of 2 | not the same number of sprites |" in table and any(line.startswith("| All rules | 0 of 1 | 1 of 2 |") for line in table), table
    assert "| No symbol or logo | not judged | 1 of 2 |  |" in table and "| Median heads, raw | 2 | 2 | |" in table, table
    assert against(new, []) == []

    # An earlier run read back from its file counts the same as when it was measured. A failed call
    # still counts in the cost and in the number tried.
    ran = [result(), result(no_symbol="no"), result(status="no-image")]
    with tempfile.TemporaryDirectory() as tmp:
        with (file := Path(tmp) / "results.csv").open("w", newline="") as f:
            table = csv.DictWriter(f, list(dict.fromkeys(k for r in ran for k in r)))
            table.writeheader()
            table.writerows(ran)
        read = read_results(file)
        assert add_runs([], [file.parent, file.parent]) == read, "a model in two runs was counted twice"
        other = [r | {"type": "trainer"} for r in ran]
        assert add_runs(other, [file.parent]) == other + read
    printed = []
    for rows in (ran, read):
        with contextlib.redirect_stdout(io.StringIO()) as out:
            tables(rows + [r | {"model": "b/n", "passes": False} for r in rows], {"overworld-01": 0.5}, [], ["n", "gone", "m"])
        printed.append(out.getvalue())
    assert printed[0] == printed[1], printed
    lines = [line for line in printed[0].splitlines() if line.startswith("|")][2:]
    assert [line.split(" ")[1] for line in lines] == ["n", "gone", "m"] and "no results" in lines[1], lines
    assert "| 1 of 3 | 2.0, 2.0 | 28 to 28 | $0.0100 | 1.0 | $0.030 |" in lines[2] and lines[0].endswith("| none passed |"), lines
    assert len({line.count("|") for line in printed[0].splitlines() if line.startswith("|")}) == 1, "a row has too few cells"

    # Heads high: 28 rows with the chin 14 down is 2.0; 10 down is 2.8; 18 down is 1.56, shown as 1.6.
    assert result()["heads"] == 2 and result()["raw_heads"] == 2
    assert not result(chin_row="12")["passes"] and result(chin_row="20")["right_heads"] and not result(chin_row="21")["right_heads"]
    assert not result(raw_chin="40")["right_raw_heads"]
    assert result(kind="trainer", chin_row="9", block="11")["passes"], "a trainer needs no symmetry or pupils"
    assert not result(kind="trainer", chin_row="9", block="9")["passes"], "93 rows is too fine"
    assert not result(kind="trainer", chin_row="9", block="11", no_symbol="no")["passes"]

    # Drawn grid: 840 pixels tall is 28 rows of 30, 42 of 20 and 21 of 40.
    assert result()["drawn_rows"] == 28 and not result(block="20")["passes"] and not result(block="40")["passes"]

    # Symmetry: an arm on one side fails, the same shape marked as a carried item doesn't count.
    lopsided = sprite.copy()
    lopsided[18:28, 5:11] = 200, 150, 120, 255
    assert result()["symmetry"] == 1
    assert result(picture=lopsided)["symmetry"] == 0.7 and not result(picture=lopsided)["passes"]
    assert result(picture=lopsided, item="5 18 6 10")["symmetry"] == 1
    both = lopsided.copy()
    both[18:28, 21:27] = 200, 150, 120, 255
    both[16:18, 21:23] = 200, 150, 120, 255  # 4 uneven pixels beside 140 even ones and the two arms
    assert result(picture=both)["symmetry"] == 0.985
    assert result(picture=both, item="5 18 6 10")["symmetry"] == 0.972, "the arm across from the item counted"
    high = sprite.copy()
    high[2:8, 5:11] = 200, 150, 120, 255  # uneven hair above the chin is allowed
    assert result(picture=high)["symmetry"] == 1
    assert result(background_removed="no")["symmetry"] is None and not result(one_person="no")["right_symmetry"]

    # Pupils: missing, uneven, off centre, wrong size, too light.
    assert not any(result(**bad)["right_pupils"] for bad in (
        {"left_pupil": ""}, {"right_pupil": "18 9 1 2"}, {"right_pupil": "17 8 2 2"}, {"right_pupil": "19 8 1 2"},
        {"left_pupil": "13 8 1 1", "right_pupil": "18 8 1 1"}, {"left_pupil": "14 8 1 2", "right_pupil": "17 8 1 2"}))
    shifted = np.roll(sprite, 1, axis=1)
    assert result(picture=shifted, left_pupil="14 8 1 2", right_pupil="19 8 1 2")["right_pupils"]
    moved = sprite.copy()
    moved[8:10, 11:21] = 20, 20, 20, 255
    assert result(picture=moved)["right_pupils"] and not result(picture=moved, left_pupil="12 8 1 2")["right_pupils"]

    # Half the head's rows are centred on 15.5 and half on 16, so the body decides: 15.5, then 16.
    between = sprite.copy()
    between[2:9, 21] = 200, 150, 120, 255
    assert result(picture=between)["centre"] == 15.5 and result(picture=between)["right_pupils"]
    between[16:30, 21] = 200, 150, 120, 255
    assert result(picture=between)["centre"] == 16 and not result(picture=between)["right_pupils"]

    probe = call | {"type": "probe"}
    assert join([probe, call | {"type": "traits"}], {}, {}, [], None, None) == []
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--run", type=outside_repo)
    p.add_argument("--cleaned", default="cleaned")
    p.add_argument("--before", type=Path, help="folder of an earlier run to compare with")
    p.add_argument("--beside", type=Path, action="append", default=[], help="folder of an earlier run to add to the tables")
    p.add_argument("--models", type=lambda v: v.split(","), help="models to show, all if left out")
    p.add_argument("--blind", action="store_true")
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    elif not args.run:
        p.error("--run is required")
    elif args.blind:
        blind(args.run, args.run / args.cleaned)
    else:
        cleaned = args.run / args.cleaned
        calls = [json.loads(line) for line in (args.run / "calls.jsonl").read_text().splitlines()]
        checks = json.loads((cleaned / "checks.json").read_text())
        with (cleaned / "blind/verdicts.csv").open() as f:
            rows = join(calls, checks,
                        json.loads((cleaned / "blind/key.json").read_text()), list(csv.DictReader(f)),
                        lambda stem: np.asarray(Image.open(cleaned / f"{stem}.png").convert("RGBA")),
                        lambda stem: [best(gaps) for gaps in picture_gaps(args.run, stem, checks[stem]["raw_box"])])
        with (args.run / "results.csv").open("w", newline="") as f:
            table = csv.DictWriter(f, list(dict.fromkeys(k for r in rows for k in r)))
            table.writeheader()
            table.writerows(rows)
        with (args.run / "heads.csv").open() as f:
            tables(add_runs(rows, args.beside), {r["figure"]: float(r["chin"]) for r in csv.DictReader(f)}, calls, args.models)
        if args.before:
            with (args.before / "results.csv").open() as f:
                print(*against(rows, list(csv.DictReader(f))), sep="\n")
