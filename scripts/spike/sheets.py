# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow"]
# ///
"""Contact sheets: the example sprites on top, then the raw figures and the sprites made from them.

  uv run sheets.py --run DIR --cleaned NAME --examples DIR --models a,b
      writes DIR/sheets/<type>.png, a row per photo and model: raw 1, cleaned 1, raw 2, cleaned 2
  uv run sheets.py --run DIR --cleaned NAME --pairs DIR --earlier OLD --models a,b
      writes DIR/sheets/<type>.png for the types DIR has: the photo and sprite pairs in --pairs/<type>
      on top, then a row per photo with, for each model and try, the raw figure of the earlier run in OLD, then raw and cleaned in DIR
  uv run sheets.py --run DIR --grid trainer --models a,b [--earlier OLD --earlier OLDER]
      writes DIR/sheets/raw-grid-trainer.png, a row per photo with the tries grouped by model. Before
      the run is measured it shows the full pictures. After that it shows the figures, and
      cleaned-grid-trainer.png the sprites, all at the same zoom per drawn pixel. Files stay under
      7 MB. A model with no pictures in DIR is taken from the first --earlier folder that has some
  uv run sheets.py --run DIR --cleaned NAME --before OLD --models a,b
      writes DIR/NAME/compare/<photo>-<type>.png: raw figure, sprite in OLD, sprite in NAME, all
      drawn at the same height so a changed width shows

Every drawn pixel is the same size on a contact sheet, so a raw figure drawn in smaller blocks than
the examples comes out larger than them. Rows follow the order of --models. DIR holds raw/ and, for
the contact sheets, the results.csv results.py wrote and the example chins in heads.csv. NAME holds
the sprites and checks.json clean.py wrote.

  uv run sheets.py --self-test
"""
import argparse, csv, io, json, tempfile
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFont

from folders import outside_repo, refuses_repo
from pictures import named, words

GAP, HEAD = 12, 30
MOST_BYTES = 7_000_000  # for a grid, so it can be sent
LABEL_WIDE = 360  # room for the labels of a cleaned sprite, the longest ones
# Example sheet, the side of one sprite, and how many screen pixels one drawn pixel gets.
EXAMPLES = {"trainer": ("trainer/trainer-sheet-80.png", 80, 4), "overworld": ("overworld/overworld-sheet-32.png", 32, 8)}
NUMBERS = {"trainer": ["02", "04", "06"], "overworld": ["01", "02", "03", "04", "05", "06"]}  # the pairs each call got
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
    if row.get("no_symbol"):
        more.append(say("no symbol", row["no_symbol"]))
    more.append(say("basics", row["basic"]))
    return (say(f"{float(row['heads']):.1f} heads " + ("pass" if row["right_heads"] == "True" else "fail"), row["right_heads"])
            + (", all rules pass" if row["passes"] == "True" else ", all rules FAIL"), " ".join(more))


def raw_tile(run, stem, row, box, zoom):
    """The raw figure, scaled so each block the model drew is one drawn pixel at this zoom."""
    tile = Image.open(run / "raw" / f"{stem}.png").convert("RGBA").crop(box)
    scale = int(row["drawn_rows"]) * zoom / tile.height
    return tile.resize((round(tile.width * scale), round(tile.height * scale)), Image.Resampling.LANCZOS)


def sprite_tile(folder, stem, side, zoom):
    return Image.open(folder / f"{stem}.png").convert("RGBA").resize((side * zoom, side * zoom), Image.Resampling.NEAREST)


def sheet(kind, models, run, cleaned, examples, results, heads, boxes):
    file, side, zoom = EXAMPLES[kind]
    font, small = ImageFont.load_default(18), ImageFont.load_default(14)
    lines = []
    for photo in sorted({key[0] for key in results if key[2] == kind}):
        for model in models:
            tiles = []
            for n in "12":
                row, stem = results[photo, model, kind, n], f"{photo}_{model}_{kind}_{n}"
                for step in ("raw", "cleaned"):
                    if row["status"] != "200":
                        tiles.append((None, ("no picture", "")))
                        continue
                    if step == "raw":
                        tile = raw_tile(run, stem, row, boxes[stem]["raw_box"], zoom)
                    else:
                        tile = sprite_tile(cleaned, stem, side, zoom)
                    tiles.append((tile, labels(kind, row, step)))
            lines.append((photo, model, tiles))
    # Raw figures differ in width, so each column is as wide as its widest tile or label.
    widths = [max([(400, LABEL_WIDE, 300, LABEL_WIDE)[c]] + [t[c][0].width for *_, t in lines if t[c][0]]) for c in range(4)]
    tall = [max([side * zoom] + [t.height for t, _ in tiles if t]) for *_, tiles in lines]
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
    for (photo, model, tiles), height in zip(lines, tall):
        name = f"photo {photo}  {model}"
        pen.line((0, y - GAP // 2, im.width, y - GAP // 2), fill=(90, 90, 90))
        pen.text((GAP, y + 70), words(photo), fill="yellow", font=small)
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


def pairs_sheet(kind, models, run, cleaned, earlier, pairs, numbers, results, boxes):
    """results and boxes hold the earlier run's first, then this run's."""
    _, side, zoom = EXAMPLES[kind]
    font, small = ImageFont.load_default(18), ImageFont.load_default(14)
    lines = []
    for photo in sorted({key[0] for key in results[1] if key[2] == kind}):
        tiles = []
        for model in models:
            for n in "12":
                stem = f"{photo}_{model}_{kind}_{n}"
                old, new = (r[photo, model, kind, n] for r in results)
                for name, row, step in ((old["prompt"], old, "raw"), (new["prompt"], new, "raw"), (new["prompt"], new, "cleaned")):
                    if row["status"] != "200":
                        tiles.append((None, (f"{name} {step}", "no picture", "")))
                    elif step == "cleaned":
                        tiles.append((sprite_tile(cleaned, stem, side, zoom), (f"{name.split('.')[1]} cleaned {n}", *labels(kind, row, step))))
                    else:
                        where, box = (earlier, boxes[0]) if row is old else (run, boxes[1])
                        tiles.append((raw_tile(where, stem, row, box[stem]["raw_box"], zoom), (f"{name.split('.')[1]} raw {n}", *labels(kind, row, step))))
        lines.append((photo, tiles))
    widths = [max([LABEL_WIDE if c % 3 == 2 else 240] + [tiles[c][0].width for _, tiles in lines if tiles[c][0]]) for c in range(len(lines[0][1]))]
    head, cell, top = 3 * HEAD, side * zoom, 2 * HEAD + side * zoom + GAP
    tall = [max(tile.height for tile, _ in tiles if tile) for _, tiles in lines]
    im = Image.new("RGB", (GAP + sum(widths) + len(widths) * GAP, top + HEAD + sum(tall) + len(tall) * (head + GAP)), GREY)
    pen = ImageDraw.Draw(im)
    pen.text((GAP, 5), f"The pairs every call got. Every sprite and raw figure is at the same zoom per drawn pixel: {zoom}. "
             "Capitals mark a rule that failed.", fill="white", font=font)
    x = GAP
    for number in numbers:
        photo, sprite = (Image.open(next(pairs.glob(f"pair-{number}-*-{part}.*"))) for part in ("photo", "sprite"))
        photo = photo.convert("RGB").resize((round(cell * photo.width / photo.height), cell), Image.Resampling.LANCZOS)
        sprite = sprite.convert("RGBA").resize((cell, cell), Image.Resampling.NEAREST)
        im.paste(photo, (x, HEAD))
        im.paste(sprite, (x + photo.width, HEAD), sprite)
        pen.text((x, HEAD + cell + 4), f"pair {number}", fill="white", font=font)
        x += photo.width + cell + 3 * GAP
    starts = [GAP + sum(widths[:c]) + c * GAP for c in range(len(widths))]
    for m, model in enumerate(models):
        pen.text((starts[m * len(widths) // len(models)], top), model, fill="yellow", font=ImageFont.load_default(24))
    y = top + HEAD + GAP
    for (photo, tiles), height in zip(lines, tall):
        pen.line((0, y - GAP // 2, im.width, y - GAP // 2), fill=(90, 90, 90))
        for c, (tile, text) in enumerate(tiles):
            pen.text((starts[c], y), (f"photo {photo}  " if c == 0 else "") + text[0], fill="yellow", font=font)
            pen.text((starts[c], y + 26), text[1], fill="white", font=small)
            pen.text((starts[c], y + 48), text[2], fill="white", font=small)
            if c == 0:
                pen.text((GAP, y + 68), words(photo), fill="yellow", font=small)
            if tile:
                im.paste(tile, (starts[c] + (widths[c] - tile.width) // 2, y + head + height - tile.height), tile)
        y += head + height + GAP
    return im


def picture(run, cleaned, stem, kind, step, zoom, measured):
    """A full picture at 1/16 size per zoom step, or once measured, the figure at zoom screen pixels per drawn pixel."""
    if not (run / "raw" / f"{stem}.png").exists():
        return None
    if step == "cleaned":
        tile = sprite_tile(run / cleaned, stem, EXAMPLES[kind][1], zoom)
        return tile.crop(tile.getchannel("A").getbbox())
    if not measured:
        return Image.open(run / "raw" / f"{stem}.png").convert("RGBA").resize((64 * zoom, 64 * zoom), Image.Resampling.LANCZOS)
    photo, model, _, n = stem.split("_")
    results, checks = measured[run]
    return raw_tile(run, stem, results[photo, model, kind, n], checks[stem]["raw_box"], zoom)


def grid(kind, step, source, photos, runs, zoom, measured):
    """A row per photo. The two tries of a model touch, under its name, with a wide gap to the next model.

    source has the run each model comes from, and runs the folder with the sprites of each run."""
    big, small, apart = ImageFont.load_default(48), ImageFont.load_default(22), 60
    models = list(source)
    tiles = {(p, m, n): picture(source[m], runs[source[m]], f"{p}_{m}_{kind}_{n}", kind, step, zoom, measured)
             for p in photos for m in models for n in "12"}
    heading = {p: named(f"photo {p}", p) for p in photos}
    half = max([int(small.getlength(text) / 2) + 1 for text in heading.values()], default=0)  # a heading spans both tries
    wide = {m: max([t.width for (_, model, _), t in tiles.items() if t and model == m] + [int(big.getlength(m) / 2) + 1, half]) + GAP for m in models}
    tall = {p: max([t.height for (photo, _, _), t in tiles.items() if t and photo == p] + [HEAD]) for p in photos}
    im = Image.new("RGB", (apart * (len(models) + 1) + 2 * sum(wide.values()), 60 + sum(tall.values()) + len(photos) * (HEAD + GAP)), GREY)
    pen, x = ImageDraw.Draw(im), apart
    for model in models:
        if x > apart:
            pen.line((x - apart // 2, 0, x - apart // 2, im.height), fill="white", width=3)
        pen.text((x, 2), model, fill="yellow", font=big)
        y = 60
        for photo in photos:
            pen.text((x, y), heading[photo], fill="white", font=small)
            for i, n in enumerate("12"):
                if tile := tiles[photo, model, n]:
                    im.paste(tile, (x + wide[model] + (GAP // 2 if n == "2" else -GAP // 2 - tile.width), y + HEAD + tall[photo] - tile.height), tile)
                else:
                    pen.text((x + i * wide[model], y + HEAD), "no picture", fill="white", font=small)
            y += HEAD + tall[photo] + GAP
        x += 2 * wide[model] + apart
    return im


def grids(kind, models, runs):
    """The raw grid, and the cleaned one once every model is measured, both at the largest zoom that fits MOST_BYTES.

    runs has the folder with the sprites of each run, newest run first."""
    new = next(iter(runs))
    photos = sorted({f.name.split("_")[0] for f in (new / "raw").glob(f"*_{kind}_*.png")})
    # A model comes from one run only, so a failed call never shows an older picture.
    source = {m: next((d for d in runs if any(d.glob(f"raw/*_{m}_{kind}_*.png"))), new) for m in models}
    measured = {d: read_run(d, cleaned) for d, cleaned in runs.items() if (d / "results.csv").exists()}
    if not all(d in measured and drawn(kind, [m], measured[d][0]) for m, d in source.items()):
        measured = None
    # A picture drawn after the measuring has no numbers yet, nor has a failed call that was tried again.
    elif any(measured[d][0].get((p, m, kind, n), {}).get("status") != "200" or f"{p}_{m}_{kind}_{n}" not in measured[d][1]
             for m, d in source.items() for p in photos for n in "12" if (d / "raw" / f"{p}_{m}_{kind}_{n}.png").exists()):
        measured = None
    for zoom in range(EXAMPLES[kind][2] if measured else 8, 0, -1):
        pages = {f"{step}-grid-{kind}": grid(kind, step, source, photos, runs, zoom, measured) for step in (("raw", "cleaned") if measured else ("raw",))}
        if all(size(page) < MOST_BYTES for page in pages.values()):
            return pages


def size(page):
    page.save(file := io.BytesIO(), "PNG")
    return file.tell()


def drawn(kind, models, *runs):
    """The models that every one of these runs has results for."""
    return [m for m in models if all(any(key[1:3] == (m, kind) for key in results) for results in runs)]


def read_run(run, cleaned):
    with (run / "results.csv").open() as f:
        results = {(r["photo"], r["model"].split("/")[1], r["type"], r["try"]): r for r in csv.DictReader(f)}
    return results, json.loads((run / cleaned / "checks.json").read_text())


def compare(photo, kind, models, run, old, new, checks):
    font, tall = ImageFont.load_default(18), 600
    wide = 460  # fits every figure at this height; wider ones are scaled down
    im = Image.new("RGB", (GAP + 6 * (wide + GAP), HEAD + len(models) * (tall + HEAD + GAP) + GAP), GREY)
    pen = ImageDraw.Draw(im)
    pen.text((GAP, 5), named(f"photo {photo}", photo), fill="yellow", font=font)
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
            x, y = GAP + c * (wide + GAP), HEAD + GAP + r * (tall + HEAD + GAP)
            pen.text((x, y), label, fill="white", font=font)
            im.paste(tile, (x + (wide - tile.width) // 2, y + HEAD), tile)
    return im


def save(out, pages):
    outside_repo(out)  # --cleaned can lead out of --run
    out.mkdir(exist_ok=True)
    for name, page in pages.items():
        page.save(out / f"{name}.png")
        print(out / f"{name}.png")


def self_test():
    refuses_repo(p, "--run")

    def make(run, model, kind, colour, cleaned="cleaned", measured=True, failed=(), prompt="p.v1"):
        """Two tries of one photo: a figure of 20 blocks and its sprite in this colour, on magenta."""
        for folder in ("raw", cleaned):
            (run / folder).mkdir(parents=True, exist_ok=True)
        rules = ("right_raw_heads", "right_heads", "right_grid", "right_symmetry", "right_pupils", "basic", "passes")
        lines, checks = [], json.loads((run / cleaned / "checks.json").read_text()) if (run / cleaned / "checks.json").exists() else {}
        for n in "12":
            stem = f"01_{model}_{kind}_{n}"
            if n not in failed:
                raw, sprite = Image.new("RGB", (1024, 1024), "magenta"), Image.new("RGBA", (80, 80) if kind == "trainer" else (32, 32))
                raw.paste(colour, (400, 200, 600, 800))
                sprite.paste(colour, (10, 5, 17, 25))
                raw.save(run / "raw" / f"{stem}.png")
                sprite.save(run / cleaned / f"{stem}.png")
                checks[stem] = {"raw_box": [400, 200, 600, 800]}
            lines.append({"photo": "01", "model": f"x/{model}", "type": kind, "try": n, "drawn_rows": "" if n in failed else 20,
                          "status": "no-image" if n in failed else 200, "raw_heads": 2, "heads": 2, "prompt": prompt, **dict.fromkeys(rules, "" if n in failed else True)})
        if measured:
            (run / cleaned / "checks.json").write_text(json.dumps(checks))
            new = not (run / "results.csv").exists()
            with (run / "results.csv").open("a", newline="") as f:
                table = csv.DictWriter(f, list(lines[0]))
                table.writeheader() if new else None
                table.writerows(lines)

    def has(page, colour):
        return any(c == colour for _, c in page.getcolors(1 << 24))

    def repaint(path, colour):
        sprite = Image.open(path)
        sprite.paste(colour, (10, 5, 17, 25))
        sprite.save(path)

    def spot(page, colour, last=False):
        """The first or last column that has this colour."""
        red, green, blue = ImageChops.difference(page, Image.new("RGB", page.size, colour)).split()
        apart = ImageChops.lighter(ImageChops.lighter(red, green), blue)
        left, _, right, _ = apart.point([255] + [0] * 255).getbbox()
        return right - 1 if last else left

    red, blue, green, magenta, yellow = (255, 0, 0), (0, 0, 255), (0, 128, 0), (255, 0, 255), (200, 200, 0)
    with tempfile.TemporaryDirectory() as tmp:
        (Path(tmp) / "repo/.git").mkdir(parents=True)
        try:
            save(Path(tmp) / "repo/sheets", {})
            raise AssertionError("made a sheets folder inside a repo")
        except argparse.ArgumentTypeError:
            pass
        new, old = Path(tmp) / "new", Path(tmp) / "old"
        runs = {new: "second", old: "cleaned"}
        make(old, "a", "trainer", blue)
        make(old, "b", "trainer", green)
        # A new run that isn't measured shows full pictures, also when the older one has numbers for the same model.
        make(new, "a", "trainer", red, "second", measured=False)
        pages = grids("trainer", ["a", "b", "gone"], runs)
        page = pages["raw-grid-trainer"]
        assert list(pages) == ["raw-grid-trainer"] and has(page, red) and has(page, green) and not has(page, blue)
        assert page.height > 512, "full pictures are too small"
        # Measured: figures and sprites. The failed try stays empty though the older run has a picture of it.
        (new / "raw/01_a_trainer_2.png").unlink()
        make(new, "a", "trainer", red, "second", failed="2")
        pages = grids("trainer", ["b", "a"], runs)
        assert list(pages) == ["raw-grid-trainer", "cleaned-grid-trainer"]
        for page in pages.values():
            assert has(page, red) and has(page, green) and not has(page, blue) and page.height < 200, page.size
        assert has(pages["raw-grid-trainer"], magenta) is False and all(size(page) < MOST_BYTES for page in pages.values())
        # A picture drawn after the measuring brings the full pictures back.
        kept = (new / "second/checks.json").read_text()
        (new / "second/checks.json").write_text("{}")
        assert list(grids("trainer", ["b", "a"], runs)) == ["raw-grid-trainer"], "measured, but its sprites are gone"
        (new / "second/checks.json").write_text(kept)
        late = new / "raw/01_a_trainer_2.png"
        late.write_bytes((new / "raw/01_a_trainer_1.png").read_bytes())
        assert list(grids("trainer", ["b", "a"], runs)) == ["raw-grid-trainer"]
        checks = json.loads(kept)  # cleaned, but not measured
        (new / "second/checks.json").write_text(json.dumps(checks | dict.fromkeys(("01_a_trainer_2", "02_a_trainer_1"), checks["01_a_trainer_1"])))
        assert list(grids("trainer", ["b", "a"], runs)) == ["raw-grid-trainer"], "the failed try was drawn again"
        late.rename(new / "raw/02_a_trainer_1.png")
        assert list(grids("trainer", ["b", "a"], runs)) == ["raw-grid-trainer"]
        # A type that isn't measured yet, beside one that is.
        make(new, "a", "overworld", red, "second", measured=False)
        assert list(grids("overworld", ["a"], runs)) == ["raw-grid-overworld"]
        make(old, "a", "overworld", blue)
        assert drawn("overworld", ["a", "b"], read_run(old, "cleaned")[0]) == ["a"], "b drew no overworld sprites"

        # --pairs: the pairs that were sent on top, then per try the earlier raw figure, the new one and its sprite.
        before, after, pairs = Path(tmp) / "before", Path(tmp) / "after", Path(tmp) / "pairs"
        pairs.mkdir()
        teal, orange = (0, 128, 128), (255, 165, 0)
        Image.new("RGB", (60, 80), teal).save(pairs / "pair-02-x-photo.png")
        Image.new("RGBA", (80, 80), orange).save(pairs / "pair-02-x-sprite.png")
        Image.new("RGB", (60, 80), green).save(pairs / "pair-04-x-photo.png")  # not sent
        make(before, "a", "trainer", blue, prompt="trainer.v1")
        make(after, "a", "trainer", red, failed="2", prompt="trainer.v2")
        repaint(after / "cleaned/01_a_trainer_1.png", yellow)
        results, boxes = zip(read_run(before, "cleaned"), read_run(after, "cleaned"))
        page = pairs_sheet("trainer", ["a"], after, after / "cleaned", before, pairs, ["02"], results, boxes)
        assert has(page, teal) and has(page, orange) and not has(page, green)
        row = page.crop((0, 2 * HEAD + 80 * EXAMPLES["trainer"][2] + GAP, *page.size))
        spots = [spot(row, color) for color in (blue, red, yellow)]
        assert spots == sorted(spots), f"raw before, raw after and cleaned are out of order: {spots}"
        # The failed second try leaves its places empty, though the run before has that picture.
        assert spot(row, red, last=True) < spot(row, blue, last=True), "no earlier picture beside the failed try"

        # --before: raw, the old sprite and the new one, for both tries, all equally tall.
        (after / "old").mkdir()
        for n in "12":
            for folder, color in (("old", blue), ("cleaned", green)):
                Image.new("RGBA", (80, 80)).save(after / folder / f"01_b_trainer_{n}.png")
                repaint(after / folder / f"01_b_trainer_{n}.png", color)
            Image.new("RGB", (1024, 1024), red).save(after / f"raw/01_b_trainer_{n}.png")
        checks = dict.fromkeys(("01_b_trainer_1", "01_b_trainer_2"), {"raw_box": [400, 200, 600, 800]})
        page = compare("01", "trainer", ["b"], after, after / "old", after / "cleaned", checks)
        middles = [GAP + c * (460 + GAP) + 230 for c in range(6)]
        for y in (GAP + 2 * HEAD + 2, GAP + 2 * HEAD + 597):  # the top and bottom of each figure
            assert [page.getpixel((x, y)) for x in middles] == [red, blue, green] * 2, y

    # The longest labels fit their column.
    failed = {k: "False" for k in ("right_heads", "right_grid", "right_symmetry", "right_pupils", "no_symbol", "basic", "passes")}
    for kind in EXAMPLES:
        for text, height in zip(labels(kind, failed | {"heads": "10.0"}, "cleaned"), (18, 14)):
            assert ImageFont.load_default(height).getlength(text) <= LABEL_WIDE, text
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--run", type=outside_repo)
    p.add_argument("--cleaned", default="cleaned")
    p.add_argument("--examples", type=Path)
    p.add_argument("--before", help="folder in --run with the sprites to compare against")
    p.add_argument("--pairs", type=Path, help="folder with the photo and sprite pairs of each type")
    p.add_argument("--numbers", type=lambda v: v.split(","), help="pairs that were sent, all six or trainer 02,04,06 if left out")
    p.add_argument("--earlier", type=Path, action="append", default=[],
                   help="folder of the run to compare raw figures with, or of runs to fill the grid from")
    p.add_argument("--grid", choices=list(EXAMPLES))
    p.add_argument("--models", type=lambda v: v.split(","))
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
        raise SystemExit
    if not args.run or not args.models:
        p.error("--run and --models are required")
    if sum(map(bool, (args.examples, args.before, args.pairs, args.grid))) != 1 or args.pairs and len(args.earlier) != 1:
        p.error("give one of --examples, --before, --grid, or --pairs with --earlier")
    cleaned = args.run / args.cleaned
    pages = {}
    if args.grid:
        out = args.run / "sheets"
        pages = grids(args.grid, args.models, {args.run: args.cleaned, **{d: "cleaned" for d in args.earlier}})
    elif args.before:
        out, checks = cleaned / "compare", json.loads((cleaned / "checks.json").read_text())
        for photo, kind in sorted({(s.split("_")[0], s.split("_")[2]) for s in checks}):
            pages[f"{photo}-{kind}"] = compare(photo, kind, args.models, args.run, args.run / args.before, cleaned, checks)
    elif args.pairs:
        out = args.run / "sheets"
        results, boxes = zip(read_run(args.earlier[0], "cleaned"), read_run(args.run, args.cleaned))
        for kind in sorted({key[2] for key in results[1]}):
            pages[kind] = pairs_sheet(kind, drawn(kind, args.models, *results), args.run, cleaned, args.earlier[0], args.pairs / kind,
                                      args.numbers or NUMBERS[kind], results, boxes)
    else:
        out = args.run / "sheets"
        results, checks = read_run(args.run, args.cleaned)
        with (args.run / "heads.csv").open() as f:
            heads = {r["figure"]: 1 / float(r["chin"]) for r in csv.DictReader(f)}
        for kind in sorted({key[2] for key in results}):
            pages[kind] = sheet(kind, drawn(kind, args.models, results), args.run, cleaned, args.examples, results, heads, checks)
    save(out, pages)
