# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow"]
# ///
"""One contact sheet per sprite type: the example sprites on top, then a row per photo and model.

  uv run sheets.py --run DIR --cleaned NAME --examples DIR --models a,b
      writes DIR/sheets/<type>.png: raw 1, cleaned 1, raw 2, cleaned 2
  uv run sheets.py --run DIR --cleaned NAME --before OLD --models a,b
      writes DIR/NAME/compare/<photo>-<type>.png: raw figure, sprite in OLD, sprite in NAME, all
      drawn at the same height so a changed width shows

Every drawn pixel is the same size on a contact sheet, so a raw figure drawn in smaller blocks than
the examples comes out larger than them. Rows follow the order of --models. DIR holds raw/ and, for
the contact sheets, the results.csv results.py wrote and the example chins in heads.csv. NAME holds
the sprites and checks.json clean.py wrote.
"""
import argparse, csv, json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

GAP, HEAD = 12, 30
# Example sheet, the side of one sprite, and how many screen pixels one drawn pixel gets.
EXAMPLES = {"trainer": ("trainer/trainer-sheet-80.png", 80, 4), "overworld": ("overworld/overworld-sheet-32.png", 32, 8)}
GREY = (128, 128, 128)


def labels(kind, row, step):
    """Two lines over each tile. A rule that failed is in capitals."""
    def say(text, passed):
        return text if passed == "True" else text.upper()
    if step == "raw":
        return (say(f"{float(row['raw_heads']):.1f} heads " + ("pass" if row["right_raw_heads"] == "True" else "fail"), row["right_raw_heads"]),
                say(f"{row['drawn_rows']} rows", row["right_grid"]))
    more = [say("heads", row["right_heads"]), say("rows", row["right_grid"])]
    if kind == "overworld":
        more += [say("symmetry", row["right_symmetry"]), say("pupils", row["right_pupils"])]
    more.append(say("basics", row["basic"]))
    return (say(f"{float(row['heads']):.1f} heads " + ("pass" if row["right_heads"] == "True" else "fail"), row["right_heads"])
            + (", all rules pass" if row["passes"] == "True" else ", all rules FAIL"), " ".join(more))


def sheet(kind, models, run, cleaned, examples, results, heads, boxes):
    file, side, zoom = EXAMPLES[kind]
    font, small = ImageFont.load_default(18), ImageFont.load_default(14)
    lines = []
    for photo in sorted({key[0] for key in results}):
        for model in models:
            tiles = []
            for n in "12":
                row, stem = results[photo, model, kind, n], f"{photo}_{model}_{kind}_{n}"
                for step in ("raw", "cleaned"):
                    if row["status"] != "200":
                        tiles.append((None, ("no picture", "")))
                        continue
                    if step == "raw":
                        left, top, right, bottom = boxes[stem]["raw_box"]
                        tile = Image.open(run / "raw" / f"{stem}.png").convert("RGBA").crop((left, top, right, bottom))
                        scale = int(row["drawn_rows"]) * zoom / tile.height
                        tile = tile.resize((round(tile.width * scale), round(tile.height * scale)), Image.Resampling.LANCZOS)
                    else:
                        tile = Image.open(cleaned / f"{stem}.png").convert("RGBA").resize((side * zoom, side * zoom), 0)
                    tiles.append((tile, labels(kind, row, step)))
            lines.append((f"photo {photo}  {model}", tiles))
    # Raw figures differ in width, so each column is as wide as its widest tile.
    widths = [max([300] + [t[c][0].width for _, t in lines if t[c][0]]) for c in range(4)]
    tall = [max([side * zoom] + [t.height for t, _ in tiles if t]) for _, tiles in lines]
    head = 3 * HEAD
    top = HEAD + side * zoom + HEAD + GAP
    im = Image.new("RGB", (max(GAP + sum(widths) + 4 * GAP, GAP + 6 * (side * zoom + GAP)), top + sum(tall) + len(tall) * (head + GAP)), GREY)
    pen = ImageDraw.Draw(im)
    pen.text((GAP, 5), f"Example sprites. Every sprite below is at the same zoom per drawn pixel: {zoom}. Capitals mark a rule that failed.",
             fill="white", font=font)
    row = Image.open(examples / file).convert("RGB")
    for i in range(6):
        example = row.crop((i * side, 0, (i + 1) * side, side)).resize((side * zoom, side * zoom), 0)
        x = GAP + i * (side * zoom + GAP)
        im.paste(example, (x, HEAD))
        pen.text((x, HEAD + side * zoom + 4), f"{heads[f'{kind}-{i + 1:02}']:.1f} heads", fill="white", font=font)
    y = top
    for (name, tiles), height in zip(lines, tall):
        pen.line((0, y - GAP // 2, im.width, y - GAP // 2), fill=(90, 90, 90))
        x = GAP
        for c, (tile, text) in enumerate(tiles):
            pen.text((x, y), f"{name}  {('raw', 'cleaned')[c % 2]} {c // 2 + 1}" if c == 0 else f"{('raw', 'cleaned')[c % 2]} {c // 2 + 1}", fill="yellow", font=font)
            pen.text((x, y + 26), text[0], fill="white", font=font)
            pen.text((x, y + 52), text[1], fill="white", font=small)
            if tile:
                im.paste(tile, (x + (widths[c] - tile.width) // 2, y + head + height - tile.height), tile)
            x += widths[c] + GAP
        y += head + height + GAP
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
        out, checks = args.run / "sheets", json.loads((cleaned / "checks.json").read_text())
        with (args.run / "results.csv").open() as f:
            results = {(r["photo"], r["model"].split("/")[1], r["type"], r["try"]): r for r in csv.DictReader(f)}
        with (args.run / "heads.csv").open() as f:
            heads = {r["figure"]: 1 / float(r["chin"]) for r in csv.DictReader(f)}
        for kind in EXAMPLES:
            pages[kind] = sheet(kind, args.models, args.run, cleaned, args.examples, results, heads, checks)
    out.mkdir(exist_ok=True)
    for name, page in pages.items():
        page.save(out / f"{name}.png")
        print(out / f"{name}.png")
