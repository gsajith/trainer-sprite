# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow"]
# ///
"""One contact sheet per photo: the example sheets on top, then a row per model.

  uv run sheets.py --run DIR --cleaned NAME --examples DIR --models a,b
      writes DIR/NAME/sheets/<photo>.png
  uv run sheets.py --run DIR --cleaned NAME --before OLD --models a,b
      writes DIR/NAME/compare/<photo>-<type>.png: raw figure, sprite in OLD, sprite in NAME, all
      drawn at the same height so a changed width shows

Rows follow the order of --models. DIR holds raw/. NAME holds the sprites and checks.json clean.py
wrote, and for the contact sheets the results.csv results.py wrote. The contact sheets also read
the hand-marked chins in DIR/heads.csv, described in results.py.
"""
import argparse, csv, json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

TILE, GAP, HEAD = 320, 12, 30  # 320 is 4 times 80 and 10 times 32, so pixels stay even
# Example sheet and how many times it is enlarged to span its type's four columns.
EXAMPLES = {"trainer": ("trainer/trainer-sheet-80.png", 2), "overworld": ("overworld/overworld-sheet-32.png", 6)}
TOP = HEAD + 192 + GAP  # the taller example sheet is 32 x 6 pixels
GREY = (128, 128, 128)


def sheet(photo, models, run, cleaned, examples, results, heads):
    font = ImageFont.load_default(18)
    columns = [(kind, step, n) for kind in EXAMPLES for step in ("raw", "cleaned") for n in (1, 2)]
    im = Image.new("RGB", (GAP + len(columns) * (TILE + GAP), TOP + len(models) * (TILE + HEAD + GAP) + GAP), GREY)
    pen = ImageDraw.Draw(im)
    for i, (kind, (file, times)) in enumerate(EXAMPLES.items()):
        example = Image.open(examples / file).convert("RGB")
        x = GAP + i * 4 * (TILE + GAP)
        high = [v for figure, v in heads.items() if figure.startswith(kind)]
        pen.text((x, 5), f"Example sheet sent with every {kind} call, {min(high):.1f} to {max(high):.1f} heads high", fill="white", font=font)
        im.paste(example.resize((example.width * times, example.height * times), Image.Resampling.NEAREST), (x, HEAD))
    for r, model in enumerate(models):
        for c, (kind, step, n) in enumerate(columns):
            x, y = GAP + c * (TILE + GAP), TOP + r * (TILE + HEAD + GAP)
            row = results[photo, model, kind, str(n)]
            pen.rectangle((x - 1, y + HEAD - 1, x + TILE, y + HEAD + TILE), outline=(90, 90, 90))
            if row["status"] != "200":
                pen.text((x, y + 5), f"{model}  no picture", fill="white", font=font)
                continue
            folder = run / "raw" if step == "raw" else cleaned
            tile = Image.open(folder / f"{photo}_{model}_{kind}_{n}.png").convert("RGBA")
            if step == "raw":
                label = f"{model}  raw {n}, {heads[f'{photo}_{model}_{kind}_{n}']:.1f} heads"
                tile.thumbnail((TILE, TILE), Image.Resampling.LANCZOS)
            else:
                verdict = "pass" if row["passes"] == "True" else "FAIL"
                label = f"cleaned {n}: {row['width']}x{row['rows']}, ratio {float(row['ratio_error']):+.1%}, {verdict}"
                tile = tile.resize((TILE, TILE), Image.Resampling.NEAREST)
            pen.text((x, y + 5), label, fill="white", font=font)
            im.paste(tile, (x + (TILE - tile.width) // 2, y + HEAD), tile)
    return im


def compare(photo, kind, models, run, old, new, checks):
    font, tall = ImageFont.load_default(18), 600
    wide = 460  # fits every figure at this height; wider ones are scaled down
    im = Image.new("RGB", (GAP + 6 * (wide + GAP), len(models) * (tall + HEAD + GAP) + GAP), GREY)
    pen = ImageDraw.Draw(im)
    for r, model in enumerate(models):
        for c in range(6):
            n, step = c // 3 + 1, c % 3
            stem = f"{photo}_{model}_{kind}_{n}"
            raw = Image.open(run / "raw" / f"{stem}.png").convert("RGBA").crop(checks[stem]["raw_box"])
            if step == 0:
                tile, label, smooth = raw, f"{model} {n}, raw", Image.Resampling.LANCZOS
            else:
                tile = Image.open((old, new)[step - 1] / f"{stem}.png").convert("RGBA")
                tile = tile.crop(tile.getchannel("A").getbbox())
                error = tile.width / tile.height / (raw.width / raw.height) - 1
                label, smooth = f"{('old', 'new')[step - 1]}, ratio {error:+.1%}", Image.Resampling.NEAREST
            scale = min(tall / tile.height, wide / tile.width)
            tile = tile.resize((round(tile.width * scale), round(tile.height * scale)), smooth)
            x, y = GAP + c * (wide + GAP), GAP + r * (tall + HEAD + GAP)
            pen.text((x, y), label, fill="white", font=font)
            im.paste(tile, (x + (wide - tile.width) // 2, y + HEAD), tile)
    return im


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--run", type=Path, required=True)
    p.add_argument("--cleaned", default="cleaned")
    p.add_argument("--examples", type=Path)
    p.add_argument("--before", help="folder in --run with the sprites to compare against")
    p.add_argument("--models", type=lambda v: v.split(","), required=True)
    args = p.parse_args()
    if bool(args.examples) == bool(args.before):
        p.error("give either --examples or --before")
    cleaned = args.run / args.cleaned
    pages = {}
    if args.before:
        out, checks = cleaned / "compare", json.loads((cleaned / "checks.json").read_text())
        for photo, kind in sorted({(s.split("_")[0], s.split("_")[2]) for s in checks}):
            pages[f"{photo}-{kind}"] = compare(photo, kind, args.models, args.run, args.run / args.before, cleaned, checks)
    else:
        out = cleaned / "sheets"
        with (cleaned / "results.csv").open() as f:
            results = {(r["photo"], r["model"].split("/")[1], r["type"], r["try"]): r for r in csv.DictReader(f)}
        with (args.run / "heads.csv").open() as f:
            heads = {r["figure"]: 1 / float(r["chin"]) for r in csv.DictReader(f)}
        for photo in sorted({key[0] for key in results}):
            pages[photo] = sheet(photo, args.models, args.run, cleaned, args.examples, results, heads)
    out.mkdir(exist_ok=True)
    for name, page in pages.items():
        page.save(out / f"{name}.png")
        print(out / f"{name}.png")
