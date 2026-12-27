# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow"]
# ///
"""One contact sheet per photo: a row per model, raw pictures beside their cleaned sprites.

  uv run sheets.py --raw DIR --cleaned DIR --models a,b      writes DIR/sheets/<photo>.png

Rows follow the order of --models. --cleaned is a folder clean.py wrote.
"""
import argparse, json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

TILE, GAP, HEAD = 384, 12, 34  # 384 is 4 times 96 and 6 times 64, so pixels stay even
CANVAS = {"trainer": "96x96", "overworld": "64x64"}
GREY = (128, 128, 128)


def sheet(photo, models, raw, cleaned, checks):
    font = ImageFont.load_default(20)
    columns = [(kind, step, n) for kind in CANVAS for step in ("raw", "cleaned") for n in (1, 2)]
    width = GAP + len(columns) * (TILE + GAP)
    im = Image.new("RGB", (width, len(models) * (TILE + HEAD + GAP) + GAP), GREY)
    pen = ImageDraw.Draw(im)
    for r, model in enumerate(models):
        for c, (kind, step, n) in enumerate(columns):
            stem = f"{photo}_{model}_{kind}_{n}"
            x, y = GAP + c * (TILE + GAP), GAP + r * (TILE + HEAD + GAP)
            label = f"{model}  {kind} {step} {n}"
            if step == "raw":
                tile = Image.open(raw / f"{stem}.png").convert("RGBA")
                tile.thumbnail((TILE, TILE), Image.Resampling.LANCZOS)
            else:
                size, check = CANVAS[kind], checks[stem]
                tile = Image.open(cleaned / f"{stem}_{size}.png").convert("RGBA")
                tile = tile.resize((TILE, TILE), Image.Resampling.NEAREST)
                before, after = check["native_cells"][1], check[size]["figure"][1]
                label = f"{kind} cleaned {n}: {before} to {after} rows"
                label += "" if check[size]["fills"] else " SHORT"
                pen.rectangle((x - 1, y + HEAD - 1, x + TILE, y + HEAD + TILE), outline=(90, 90, 90))
            pen.text((x, y + 5), label, fill="white", font=font)
            im.paste(tile, (x + (TILE - tile.width) // 2, y + HEAD), tile)
    return im


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--raw", type=Path, required=True)
    p.add_argument("--cleaned", type=Path, required=True)
    p.add_argument("--models", type=lambda v: v.split(","), required=True)
    args = p.parse_args()
    checks = json.loads((args.cleaned / "checks.json").read_text())
    out = args.cleaned / "sheets"
    out.mkdir(exist_ok=True)
    for photo in sorted({stem.split("_")[0] for stem in checks}):
        sheet(photo, args.models, args.raw, args.cleaned, checks).save(out / f"{photo}.png")
        print(out / f"{photo}.png")
