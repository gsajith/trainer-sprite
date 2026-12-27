# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow"]
# ///
"""One contact sheet per photo: the example sheets on top, then a row per model.

  uv run sheets.py --run DIR --examples DIR --models a,b      writes DIR/sheets/<photo>.png

Rows follow the order of --models. DIR holds raw/ and cleaned/, and the results.csv results.py wrote.
"""
import argparse, csv
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

TILE, GAP, HEAD = 320, 12, 30  # 320 is 4 times 80 and 10 times 32, so pixels stay even
# Example sheet and how many times it is enlarged to span its type's four columns.
EXAMPLES = {"trainer": ("trainer/trainer-sheet-80.png", 2), "overworld": ("overworld/overworld-sheet-32.png", 6)}
TOP = HEAD + 192 + GAP  # the taller example sheet is 32 x 6 pixels
GREY = (128, 128, 128)


def sheet(photo, models, run, examples, results):
    font = ImageFont.load_default(18)
    columns = [(kind, step, n) for kind in EXAMPLES for step in ("raw", "cleaned") for n in (1, 2)]
    im = Image.new("RGB", (GAP + len(columns) * (TILE + GAP), TOP + len(models) * (TILE + HEAD + GAP) + GAP), GREY)
    pen = ImageDraw.Draw(im)
    for i, (kind, (file, times)) in enumerate(EXAMPLES.items()):
        example = Image.open(examples / file).convert("RGB")
        x = GAP + i * 4 * (TILE + GAP)
        pen.text((x, 5), f"Example sheet sent with every {kind} call", fill="white", font=font)
        im.paste(example.resize((example.width * times, example.height * times), Image.Resampling.NEAREST), (x, HEAD))
    for r, model in enumerate(models):
        for c, (kind, step, n) in enumerate(columns):
            x, y = GAP + c * (TILE + GAP), TOP + r * (TILE + HEAD + GAP)
            row = results[photo, model, kind, str(n)]
            pen.rectangle((x - 1, y + HEAD - 1, x + TILE, y + HEAD + TILE), outline=(90, 90, 90))
            if row["status"] != "200":
                pen.text((x, y + 5), f"{model}  no picture", fill="white", font=font)
                continue
            file = run / step / f"{photo}_{model}_{kind}_{n}.png"
            tile = Image.open(file).convert("RGBA")
            if step == "raw":
                label = f"{model}  {kind} raw {n}"
                tile.thumbnail((TILE, TILE), Image.Resampling.LANCZOS)
            else:
                verdict = "pass" if row["passes"] == "True" else "FAIL"
                label = f"cleaned {n}: {row['raw_rows']} to {row['rows']} rows, {verdict}"
                tile = tile.resize((TILE, TILE), Image.Resampling.NEAREST)
            pen.text((x, y + 5), label, fill="white", font=font)
            im.paste(tile, (x + (TILE - tile.width) // 2, y + HEAD), tile)
    return im


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--run", type=Path, required=True)
    p.add_argument("--examples", type=Path, required=True)
    p.add_argument("--models", type=lambda v: v.split(","), required=True)
    args = p.parse_args()
    with (args.run / "results.csv").open() as f:
        results = {(r["photo"], r["model"].split("/")[1], r["type"], r["try"]): r for r in csv.DictReader(f)}
    out = args.run / "sheets"
    out.mkdir(exist_ok=True)
    for photo in sorted({key[0] for key in results}):
        sheet(photo, args.models, args.run, args.examples, results).save(out / f"{photo}.png")
        print(out / f"{photo}.png")
