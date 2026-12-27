# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==13.0.0", "numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Two sets of cleanup switches side by side: raw picture, A and B with a crop of the face, and what lost its color
from A to B. No model calls.

  uv run compare_settings.py --raw DIR [--raw DIR] --a=SWITCHES --b=SWITCHES --out DIR [--marks FILE.csv]
      writes DIR/sheet-1.png and on, 8 pictures each, the most changed first and those identical in A and B last.
      Prints the same lines. The sprites are in DIR/a and DIR/b
  uv run compare_settings.py --self-test

SWITCHES are those of clean.py, such as --b="--no-together --colors 15", and "" is the standard cleanup. Keep the
"=", or a single switch is read as one of this script's. A folder works too: the sprites it holds, such as
--a=DIR/main/standard --b=DIR/branch/standard from same_as_main.py --out DIR, with the same --raw as there.

It takes the raw pictures same_as_main.py would, with the hard/ beside each folder. The sprites get the same names as there.
--marks shows the marks of count_marks.py's file under each sprite. There a picture goes by the name on the sheet, which
is its file name as in count_marks.py, and the cleanup is a or b. marks.md says what is ok. lost_colors.py says what its lines mean.
"""
import argparse, contextlib, csv, io, shlex, shutil, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from clean import crop, drifting, key_background, opaque, trainer_figure
from folders import outside_repo, refuses_repo
from lost_colors import changed, described
from pictures import words
from same_as_main import HERE, RUN_NAME, cleaned, found
from sheets import GREY

WIDE, TALL, FACE = 300, 340, 190  # a column, and the height of a sprite and of a face crop
LINE, EACH, MOST = 17, 8, 5  # a line of text, pictures per sheet, and lines about lost colors
FACE_ROWS, HALF_FACE = (0.09, 0.35), 0.17  # what the crop shows, of a figure's rows, around the middle of its head


def sprites(said, raw, names, into):
    """The figure of each picture, cleaned with these switches or read from this folder."""
    if not Path(said).is_dir() or not said:
        shutil.rmtree(into, ignore_errors=True)  # or an earlier run's checks.json would pass for this one's
        cleaned(HERE, raw, into, shlex.split(said))
        said = into
    if missing := [name for name in names if not Path(said, f"{name}.png").exists()]:
        raise SystemExit(f"{said} has no sprite for {len(missing)} of {len(names)} raw pictures, such as {missing[0]}")
    return [crop(np.asarray(Image.open(Path(said, f"{name}.png")).convert("RGBA"))) for name in names]


def face(figure):
    tall = len(figure)
    middle = np.flatnonzero((figure[:max(1, tall // 6), :, 3] > 0).any(axis=0)).mean()
    top, bottom = (int(part * tall) for part in FACE_ROWS)
    return figure[top:bottom, int(max(0, middle - HALF_FACE * tall)):int(middle + HALF_FACE * tall) + 1]


def fitted(cells, tall, smooth):
    """An enlarged copy no larger than a column. Sprites by a whole number, so every pixel stays the same size."""
    zoom = min(tall / len(cells), (WIDE - 8) / cells.shape[1])
    zoom = zoom if smooth else max(1, int(zoom))
    size = max(1, round(cells.shape[1] * zoom)), max(1, round(len(cells) * zoom))
    return Image.fromarray(cells).resize(size, Image.Resampling.LANCZOS if smooth else Image.Resampling.NEAREST)


def sheet(blocks, titles):
    """Two pictures beside each other per row. A block is its heading, the raw figure, both sprites, their marks and the lines."""
    high = LINE * (3 + MOST + 2) + TALL + FACE + 24
    im = Image.new("RGB", (6 * WIDE, 28 + high * ((len(blocks) + 1) // 2)), GREY)
    pen, font, small = ImageDraw.Draw(im), ImageFont.load_default(16), ImageFont.load_default(12)
    for i, title in enumerate(titles * 2):
        pen.text((i * WIDE + 6, 5), title, fill="yellow", font=font)
    for n, (heading, figures, marks, lines) in enumerate(blocks):
        x, y = n % 2 * 3 * WIDE, 28 + n // 2 * high
        pen.rectangle((x, y, x + 3 * WIDE - 4, y + LINE + 2), fill=(35, 35, 35))
        pen.text((x + 4, y + 2), heading, fill="yellow", font=small)
        for i, (cells, mark) in enumerate(zip(figures, ("", *marks))):
            left, top = x + i * WIDE, y + 2 * LINE + 4
            pen.text((left + 6, top - LINE), mark, fill="white", font=small)
            whole, part = fitted(cells, TALL, i == 0), fitted(face(cells), FACE, i == 0)
            im.paste(whole, (left + (WIDE - whole.width) // 2, top + TALL - whole.height), whole)
            im.paste(part, (left + (WIDE - part.width) // 2, top + TALL + 8), part)
        for i, line in enumerate(lines):
            pen.text((x + 6, y + 2 * LINE + TALL + FACE + 18 + LINE * i), line, fill="white", font=small)
    return im


def read_marks(file):
    """The marks by picture and cleanup, as text, from an open CSV in count_marks.py's format."""
    return {(row["picture"].removesuffix(".png"), row["cleanup"].lower()): ", ".join(f"{name} {mark if mark == 'ok' else mark.upper()}" for name, mark in row.items()
                                                                 if name not in ("picture", "cleanup", "tuned") and mark)
            for row in csv.DictReader(file)}


def on_sheet(pictures):
    """What each picture is called on the sheet and in the marks: its file name, or the longer one when two files share it."""
    stems = [file.stem for file in pictures.values()]
    return {name: file.stem if RUN_NAME.fullmatch(file.stem) and stems.count(file.stem) == 1 else name for name, file in pictures.items()}


def compare(pictures, a, b, out, marks):
    """Writes the sheets and returns a (name on the sheet, identical, lines) per picture, in the order they are on them."""
    if any(said and Path(said).resolve() in ((out / "a").resolve(), (out / "b").resolve()) for said in (a, b)):
        raise SystemExit("--a or --b is a folder this run writes to: give another --out")
    names = list(pictures)
    with tempfile.TemporaryDirectory() as raw, ThreadPoolExecutor(2) as pool:
        for name, file in pictures.items():
            shutil.copy(file, Path(raw, f"{name}.png"))
        ones, others = pool.map(lambda side: sprites(side[1], Path(raw), names, out / side[0]), (("a", a), ("b", b)))
    rows = []
    for name, one, other in zip(names, ones, others):
        same = one.shape == other.shape and not (one != other)[(one[..., 3] > 0) | (other[..., 3] > 0)].any()
        lines = [] if same else described(one, other, name.split("_")[-2] == "trainer", MOST)
        rows.append((name, one, other, same, 0 if same else changed(one, other), lines))
    rows.sort(key=lambda row: (row[3], -row[4], row[0]))

    blocks, called = [], on_sheet(pictures)
    if unknown := sorted({picture for picture, _ in marks} - set(called.values())):
        print(f"marks for pictures that are not here: {', '.join(unknown)}")
    for name, one, other, same, count, lines in rows:
        image = np.asarray(opaque(Image.open(pictures[name])))
        figure = crop(np.dstack([image, key_background(image)[0] * np.uint8(255)]))
        heading = " ".join(filter(None, [f"{called[name]}:", words(name)])).removesuffix(":")
        state = "identical" if same else f"{count} pixels in another color"
        blocks.append((f"{state}. {heading}", (figure, one, other), [marks.get((called[name], side), "") for side in "ab"], lines))
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("sheet-*.png"):
        old.unlink()  # an earlier run may have had more pictures
    titles = ["raw", *(f"{side.upper()}: {said or 'standard'}"[-36:] for side, said in (("a", a), ("b", b)))]
    for start in range(0, len(blocks), EACH):
        sheet(blocks[start:start + EACH], titles).save(out / f"sheet-{start // EACH + 1}.png")
    return [(called[name], same, lines) for name, *_, same, _, lines in rows]


def self_test():
    refuses_repo(p, "--out")
    with tempfile.TemporaryDirectory() as tmp:
        raws, out = Path(tmp, "run/raw"), Path(tmp, "out")
        raws.mkdir(parents=True), Path(tmp, "run/hard").mkdir()
        rng = np.random.default_rng(8)
        # Only the first is over 80 rows, so only the first changes when the face may lose rows. The second is in hard/.
        for file, tall in ((raws / "98_model_trainer_1.png", 92), (Path(tmp, "run/hard/97_model_trainer_1.png"), 78)):
            figure, mask = (drifting(part, 10, rng, False) for part in trainer_figure(tall))
            raw = np.full((figure.shape[0] + 80, figure.shape[1] + 80, 3), (255, 0, 255), np.uint8)
            raw[40:-40, 40:-40][mask] = figure[mask]
            Image.fromarray(raw).save(file)
        pictures, _ = found([raws])
        Path(out).mkdir()
        Path(out, "sheet-9.png").touch()
        for bad in (("", str(out / "a")), (str(out / "b"), "--no-whole")):
            try:
                compare(pictures, *bad, out, {})
                raise AssertionError("would have written over the sprites it was given")
            except SystemExit as stopped:
                assert "another --out" in str(stopped), stopped
        rows = compare(pictures, "", "--no-whole", out, {})
        assert [(name, same) for name, same, _ in rows] == [("98_model_trainer_1", False), ("97_model_trainer_1", True)], rows
        assert not rows[1][2] and [file.name for file in out.glob("sheet-*.png")] == ["sheet-1.png"], rows
        assert Image.open(out / "sheet-1.png").width == 6 * WIDE

        # Folders of sprites: the red bag turned grey, and the list says so.
        for side in "ab":
            shutil.copytree(out / "a", Path(tmp, side))
        changed_one = Path(tmp, "b/97_model_trainer_1-run.png")
        sprite = np.array(Image.open(changed_one).convert("RGBA"))
        bag = (sprite[..., 0] > 150) & (sprite[..., 1] < 90)
        sprite[bag, :3] = 110
        Image.fromarray(sprite).save(changed_one)
        rows = compare(pictures, str(Path(tmp, "a")), str(Path(tmp, "b")), out, {})
        assert rows[0][0] == "97_model_trainer_1" and "to #6E6E6E" in rows[0][2][0] and rows[1][1], rows
        changed_one.unlink()
        try:
            compare(pictures, "", str(Path(tmp, "b")), out, {})
            raise AssertionError("compared a sprite that isn't there")
        except SystemExit as stopped:
            assert "no sprite for 1 of 2" in str(stopped), stopped
        # One marks file serves count_marks.py and the sheet: both go by the file name, unless two files share it.
        assert on_sheet(pictures) == {f"{stem}-run": stem for stem in ("97_model_trainer_1", "98_model_trainer_1")}
        assert on_sheet({"a-x": Path("x/1_m_trainer_1.png"), "a-y": Path("y/1_m_trainer_1.png")}) == {"a-x": "a-x", "a-y": "a-y"}
        for name, shows in (("98_model_trainer_1", True), ("96_model_trainer_1", False)):
            shutil.copy(out / "a/97_model_trainer_1-run.png", changed_one)
            said = io.StringIO()
            with contextlib.redirect_stdout(said):
                compare(pictures, str(Path(tmp, "a")), str(Path(tmp, "a")), out, {(name, "a"): "eyes ok"})
            sheets = Image.open(out / "sheet-1.png")
            assert (name in said.getvalue()) != shows, said.getvalue()
            shown = np.asarray(sheets)[28 + LINE + 3:28 + 2 * LINE + 4, WIDE:2 * WIDE]
            other = np.asarray(sheets)[28 + LINE + 3:28 + 2 * LINE + 4, 4 * WIDE:5 * WIDE]
            assert ((shown != GREY).any() or (other != GREY).any()) == shows, (name, "the mark under the sprite")
    text = "picture,cleanup,tuned,eyes,mouth\nx,A,yes,ok,no\nx.png,b,yes,,ok\n"
    assert read_marks(text.splitlines()) == {("x", "a"): "eyes ok, mouth NO", ("x", "b"): "mouth ok"}
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--raw", type=Path, action="append")
    p.add_argument("--a")
    p.add_argument("--b")
    p.add_argument("--marks", type=Path)
    p.add_argument("--out", type=outside_repo)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
        raise SystemExit
    if not args.raw or args.a is None or args.b is None or not args.out:
        p.error("--raw, --a, --b and --out are required")
    pictures, unknown = found(args.raw)
    if not pictures:
        p.error("no raw pictures under --raw")
    for file in unknown:
        print(f"left out, no sprite type saved: {file}")
    marks = {}
    if args.marks:
        with args.marks.open(newline="") as file:
            marks = read_marks(file)
    rows = compare(pictures, args.a, args.b, args.out, marks)
    for name, same, lines in rows:
        if not same:
            print("\n  ".join([" ".join(filter(None, [name, words(name)])), *(lines or ["no color lost in a patch worth a line"])]))
    print(f"{sum(same for _, same, _ in rows)} of {len(rows)} identical")
