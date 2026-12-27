# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow"]
# ///
"""Judge the cleaned sprites without model names, then build the results table.

  uv run results.py --run DIR --cleaned NAME --blind
      writes DIR/NAME/blind/<type>-<page>.png, each raw figure beside its sprite in shuffled order,
      with key.json and an empty verdicts.csv. Fill in the verdicts before opening key.json.
  uv run results.py --run DIR --cleaned NAME
      joins calls.jsonl, checks.json and the verdicts into DIR/NAME/results.csv and prints the
      pass counts, the try-to-try height spread, the cost per model and how many heads high the
      figures are
  uv run results.py --self-test

DIR holds calls.jsonl, raw/ and heads.csv. heads.csv is marked by hand: figure (the name of a raw
picture, or trainer-01 and so on for the example sprites) and chin, the lower edge of the face as a
share of the figure's height. The head starts at the top of the hair or hat. NAME is the folder in it that clean.py wrote.
"""
import argparse, csv, json, random
from pathlib import Path
from statistics import mean, median

from PIL import Image, ImageDraw, ImageFont

KINDS = {"trainer": 80, "overworld": 32}
# "Two eyes" counts two separate eyes, two lenses, or a one-piece visor that spans the face.
VERDICTS = ["background_removed", "one_person", "whole_body", "raw_two_eyes", "two_eyes"]
RULES = ["right_height", "right_ratio", "right_colors", "background_removed", "one_person", "whole_body", "two_eyes"]
TILE, GAP, HEAD, ACROSS = 480, 16, 34, 2  # 480 is 6 times 80 and 15 times 32
GREY = (128, 128, 128)


def raw_figure(run, stem, box, size):
    """The figure alone, scaled to fit: the rest of the picture can give the model away."""
    im = Image.open(run / "raw" / f"{stem}.png").convert("RGB").crop(box)
    scale = size / max(im.size)
    return im.resize((round(im.width * scale), round(im.height * scale)), Image.Resampling.LANCZOS)


def blind(run, cleaned):
    out = cleaned / "blind"
    checks = json.loads((cleaned / "checks.json").read_text())
    if out.exists():
        raise SystemExit(f"{out} exists. Move it away first: a new shuffle would not match its verdicts.")
    out.mkdir()
    key, font = {}, ImageFont.load_default(24)
    for kind in KINDS:
        stems = sorted(f.stem for f in cleaned.glob(f"*_{kind}_*.png"))
        random.shuffle(stems)
        ids = {f"{kind[0].upper()}{i:02}": stem for i, stem in enumerate(stems, 1)}
        key |= ids
        items = list(ids.items())
        for page in range(0, len(items), 2 * ACROSS):
            im = Image.new("RGB", (GAP + 2 * ACROSS * (TILE + GAP), GAP + 2 * (TILE + HEAD + GAP)), GREY)
            pen = ImageDraw.Draw(im)
            for i, (code, stem) in enumerate(items[page:page + 2 * ACROSS]):
                x, y = GAP + i % ACROSS * 2 * (TILE + GAP), GAP + i // ACROSS * (TILE + HEAD + GAP)
                tile = Image.open(cleaned / f"{stem}.png").convert("RGBA").resize((TILE, TILE), 0)
                pen.text((x, y), f"{code}  photo {stem[:2]}", fill="white", font=font)
                raw = raw_figure(run, stem, checks[stem]["raw_box"], TILE)
                im.paste(raw, (x + (TILE - raw.width) // 2, y + HEAD))
                x += TILE + GAP
                pen.rectangle((x - 1, y + HEAD - 1, x + TILE, y + HEAD + TILE), outline=(90, 90, 90))
                im.paste(tile, (x, y + HEAD), tile)
            im.save(out / f"{kind}-{page // (2 * ACROSS) + 1}.png")
    (out / "key.json").write_text(json.dumps(key, indent=1))
    with (out / "verdicts.csv").open("w", newline="") as f:
        csv.writer(f).writerows([["id", *VERDICTS, "note"], *([code] for code in key)])


def join(calls, checks, key, verdicts):
    """One row per image call. A call that returned no picture counts as a failed sprite."""
    judged = {key[v["id"]]: v for v in verdicts}
    rows = []
    for c in calls:
        if c["type"] == "traits":
            continue
        stem = f"{c['photo']}_{c['model'].split('/')[1]}_{c['type']}_{c['try']}"
        row = {k: c[k] for k in ("model", "type", "photo", "try", "prompt", "returned", "cost_usd", "seconds", "status")}
        if c["status"] == 200:
            check, verdict = checks[stem], judged[stem]
            if any(verdict[k] not in ("yes", "no") for k in VERDICTS):
                raise SystemExit(f"verdict missing for {verdict['id']}")
            row |= {"raw_height_share": check["raw_height"], "ratio_error": check["ratio_error"],
                    "width": check["figure"][0], "rows": check["figure"][1], "colors": check["colors"],
                    "right_height": check["right_height"], "right_ratio": check["right_ratio"],
                    "right_colors": check["colors"] <= 15,
                    **{k: verdict[k] == "yes" for k in VERDICTS},
                    "eyes_kept": verdict["two_eyes"] == "yes" or verdict["raw_two_eyes"] == "no", "note": verdict["note"]}
        row["passes"] = c["status"] == 200 and all(row[k] for k in RULES)
        rows.append(row)
    return sorted(rows, key=lambda r: (r["type"], r["photo"], r["model"], r["try"]))


def spreads(rows, field):
    """Difference between the two tries of each photo, for photos where both returned a picture."""
    by_photo = {}
    for r in rows:
        if r["status"] == 200:
            by_photo.setdefault(r["photo"], []).append(r[field])
    return [abs(a - b) for a, b in (v for v in by_photo.values() if len(v) == 2)]


def tables(rows, total):
    models = sorted({r["model"] for r in rows}, key=lambda m: mean(r["cost_usd"] or 0 for r in rows if r["model"] == m))
    print("| Model | Trainer | Overworld | Both | Eyes kept, where the raw picture shows two | Largest ratio error | Cost per image | Cost per passing sprite | Median seconds |")
    print("|---|---|---|---|---|---|---|---|---|")
    for m in models:
        mine = [r for r in rows if r["model"] == m]
        judged = [r for r in mine if r["status"] == 200]
        eyes = [r["eyes_kept"] for r in judged if r["raw_two_eyes"]]
        passed = {k: [r["passes"] for r in mine if r["type"] == k] for k in KINDS}
        cost, wins = sum(r["cost_usd"] or 0 for r in mine), sum(r["passes"] for r in mine)
        print(f"| {m} | " + " | ".join(f"{sum(v)} of {len(v)}" for v in passed.values())
              + f" | {wins} of {len(mine)} | {sum(eyes)} of {len(eyes)} | {max(abs(r['ratio_error']) for r in judged):.1%}"
              + f" | ${cost / len(mine):.4f} | {f'${cost / wins:.3f}' if wins else 'none passed'}"
              + f" | {median(r['seconds'] for r in mine)} |")
    print("\nTry-to-try spread in raw figure height, per photo, as a share of the picture's height.\n")
    print("| Model | Type | Mean | Each photo |")
    print("|---|---|---|---|")
    for m in models:
        for kind in KINDS:
            mine = [r for r in rows if r["model"] == m and r["type"] == kind]
            share = spreads(mine, "raw_height_share")
            print(f"| {m} | {kind} | {mean(share):.1%} | {', '.join(f'{v:.1%}' for v in share)} |")
    print(f"\nTotal measured, trait lists included: ${total:.4f}")


def heads_table(chins):
    """Figure height over head height, per model and sprite type, with the example sprites on top."""
    print("\nHeads high: lowest to highest, and the median.\n")
    print("| Figures | " + " | ".join(k.capitalize() for k in KINDS) + " |")
    print("|---|---|---|")
    groups = {}
    for figure, chin in chins.items():
        name, kind = figure.split("_")[1:3] if "_" in figure else ("Example sprites", figure.split("-")[0])
        groups.setdefault(name, {}).setdefault(kind, []).append(1 / chin)
    for name, high in groups.items():
        print(f"| {name} | " + " | ".join(f"{min(high[k]):.1f} to {max(high[k]):.1f}, {median(high[k]):.1f}" for k in KINDS) + " |")


def self_test():
    call = {"model": "a/m", "type": "trainer", "photo": "01", "prompt": "p", "returned": "", "cost_usd": 0.01,
            "seconds": 1, "status": 200}
    good = {"raw_height": 0.9, "ratio_error": 0.01, "figure": [38, 76], "colors": 15,
            "right_height": True, "right_ratio": True}
    yes = dict.fromkeys(VERDICTS, "yes") | {"note": ""}

    def passes(check={}, verdict={}, **changed):
        rows = join([call | {"try": 1} | changed], {"01_m_trainer_1": good | check}, {"T01": "01_m_trainer_1"},
                    [{"id": "T01"} | yes | verdict])
        return rows[0]["passes"]

    assert passes()
    assert not passes(check={"right_height": False}) and not passes(check={"colors": 16})
    assert not passes(check={"right_ratio": False})
    assert not any(passes(verdict={k: "no"}) for k in VERDICTS if k != "raw_two_eyes")
    assert not passes(status="no-image")
    try:
        passes(verdict={"whole_body": ""})
        raise AssertionError("an empty verdict was accepted")
    except SystemExit:
        pass
    rows = [{"photo": p, "status": s, "h": h} for p, s, h in
            [("01", 200, 70), ("02", 200, 60), ("01", 200, 82), ("02", 200, 60), ("03", 200, 9), ("03", 500, 0)]]
    assert spreads(rows, "h") == [12, 0]
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--run", type=Path)
    p.add_argument("--cleaned", default="cleaned")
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
        with (cleaned / "blind/verdicts.csv").open() as f:
            rows = join(calls, json.loads((cleaned / "checks.json").read_text()),
                        json.loads((cleaned / "blind/key.json").read_text()), list(csv.DictReader(f)))
        with (cleaned / "results.csv").open("w", newline="") as f:
            table = csv.DictWriter(f, list(max(rows, key=len)))
            table.writeheader()
            table.writerows(rows)
        tables(rows, sum(c["cost_usd"] or 0 for c in calls))
        with (args.run / "heads.csv").open() as f:
            heads_table({r["figure"]: float(r["chin"]) for r in csv.DictReader(f)})
