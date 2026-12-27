# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow"]
# ///
"""Judge the cleaned sprites without model names, then build the results table.

  uv run results.py --run DIR --blind
      writes DIR/blind/<type>-<page>.png in shuffled order, DIR/blind/key.json and an empty
      DIR/blind/verdicts.csv. Fill in the verdicts before opening key.json.
  uv run results.py --run DIR
      joins calls.jsonl, cleaned/checks.json and the verdicts into DIR/results.csv and prints the
      pass counts, the try-to-try height spread and the cost per model
  uv run results.py --self-test
"""
import argparse, csv, json, random
from pathlib import Path
from statistics import mean, median

from PIL import Image, ImageDraw, ImageFont

KINDS = {"trainer": 80, "overworld": 32}
VERDICTS = ["background_removed", "one_person", "whole_body", "faces_viewer"]
TILE, GAP, HEAD, ACROSS = 480, 16, 34, 4  # 480 is 6 times 80 and 15 times 32
GREY = (128, 128, 128)


def blind(run):
    out = run / "blind"
    if out.exists():
        raise SystemExit(f"{out} exists. Move it away first: a new shuffle would not match its verdicts.")
    out.mkdir()
    key, font = {}, ImageFont.load_default(24)
    for kind in KINDS:
        stems = sorted(f.stem for f in (run / "cleaned").glob(f"*_{kind}_*.png"))
        random.shuffle(stems)
        ids = {f"{kind[0].upper()}{i:02}": stem for i, stem in enumerate(stems, 1)}
        key |= ids
        items = list(ids.items())
        for page in range(0, len(items), 2 * ACROSS):
            im = Image.new("RGB", (GAP + ACROSS * (TILE + GAP), GAP + 2 * (TILE + HEAD + GAP)), GREY)
            pen = ImageDraw.Draw(im)
            for i, (code, stem) in enumerate(items[page:page + 2 * ACROSS]):
                x, y = GAP + i % ACROSS * (TILE + GAP), GAP + i // ACROSS * (TILE + HEAD + GAP)
                tile = Image.open(run / "cleaned" / f"{stem}.png").convert("RGBA").resize((TILE, TILE), 0)
                pen.text((x, y), f"{code}  photo {stem[:2]}", fill="white", font=font)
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
            row |= {"raw_height_share": check["raw_height"], "raw_rows": check["native_cells"][1],
                    "width": check["figure"][0], "rows": check["figure"][1], "colors": check["colors"],
                    "right_height": check["right_height"], "right_colors": check["colors"] <= 15,
                    **{k: verdict[k] == "yes" for k in VERDICTS}, "note": verdict["note"]}
        row["passes"] = c["status"] == 200 and all(row[k] for k in ("right_height", "right_colors", *VERDICTS))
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
    print("| Model | Trainer | Overworld | Both | Cost per image | Cost per passing sprite | Median seconds |")
    print("|---|---|---|---|---|---|---|")
    for m in models:
        mine = [r for r in rows if r["model"] == m]
        passed = {k: [r["passes"] for r in mine if r["type"] == k] for k in KINDS}
        cost, wins = sum(r["cost_usd"] or 0 for r in mine), sum(r["passes"] for r in mine)
        print(f"| {m} | " + " | ".join(f"{sum(v)} of {len(v)}" for v in passed.values())
              + f" | {wins} of {len(mine)} | ${cost / len(mine):.4f} | {f'${cost / wins:.3f}' if wins else 'none passed'}"
              + f" | {median(r['seconds'] for r in mine)} |")
    print("\nTry-to-try spread in raw figure height, per photo. Rows are drawn grid cells.\n")
    print("| Model | Type | Rows apart, mean (each photo) | Share of picture height apart, mean (each photo) | Raw rows, range |")
    print("|---|---|---|---|---|")
    for m in models:
        for kind in KINDS:
            mine = [r for r in rows if r["model"] == m and r["type"] == kind]
            cells, share = spreads(mine, "raw_rows"), spreads(mine, "raw_height_share")
            drawn = [r["raw_rows"] for r in mine if r["status"] == 200]
            print(f"| {m} | {kind} | {mean(cells):.1f} ({', '.join(map(str, cells))}) | "
                  f"{mean(share):.1%} ({', '.join(f'{s:.1%}' for s in share)}) | {min(drawn)} to {max(drawn)} |")
    print(f"\nTotal measured, trait lists included: ${total:.4f}")


def self_test():
    call = {"model": "a/m", "type": "trainer", "photo": "01", "prompt": "p", "returned": "", "cost_usd": 0.01,
            "seconds": 1, "status": 200}
    good = {"raw_height": 0.9, "native_cells": [40, 80], "figure": [38, 76], "colors": 15, "right_height": True}
    yes = dict.fromkeys(VERDICTS, "yes") | {"note": ""}

    def passes(check={}, verdict={}, **changed):
        rows = join([call | {"try": 1} | changed], {"01_m_trainer_1": good | check}, {"T01": "01_m_trainer_1"},
                    [{"id": "T01"} | yes | verdict])
        return rows[0]["passes"]

    assert passes()
    assert not passes(check={"right_height": False}) and not passes(check={"colors": 16})
    assert not any(passes(verdict={k: "no"}) for k in VERDICTS)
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
    p.add_argument("--blind", action="store_true")
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    elif not args.run:
        p.error("--run is required")
    elif args.blind:
        blind(args.run)
    else:
        calls = [json.loads(line) for line in (args.run / "calls.jsonl").read_text().splitlines()]
        with (args.run / "blind/verdicts.csv").open() as f:
            rows = join(calls, json.loads((args.run / "cleaned/checks.json").read_text()),
                        json.loads((args.run / "blind/key.json").read_text()), list(csv.DictReader(f)))
        with (args.run / "results.csv").open("w", newline="") as f:
            table = csv.DictWriter(f, list(max(rows, key=len)))
            table.writeheader()
            table.writerows(rows)
        tables(rows, sum(c["cost_usd"] or 0 for c in calls))
