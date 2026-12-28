# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==13.0.0", "numpy==2.5.5", "scipy==1.18.1"]
# ///
"""The finish step: any raw picture to a sprite that keeps the rules of its type, and a scaled copy. No model calls.

  uv run finish.py --raw FILE --type trainer [--people 3] --out DIR
      writes DIR/sprite.png and DIR/scaled.png
  uv run finish.py --self-test
      checks it, and api/finish.py, on generated pictures

The site runs finish() in api/finish.py. The cleanup is the standard one of clean.py, which /cleanup and the local
test flow run too. A picture of two to four people goes through clean_group.py instead, and one of more through clean_large.py.
"""
import argparse, base64, hashlib, io, json, os, re, sys, tempfile, threading, urllib.error, urllib.request
from http.server import ThreadingHTTPServer
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from typing import NamedTuple

import numpy as np
from PIL import Image, ImageDraw

from clean import BLACK, CANVASES, HAIR, SKIN, WHITE, NoFigure, clean, cleaned, crop, drifting, overworld_figure, trainer_figure
from clean_group import MOST_PEOPLE, canvas_for, cleaned_group
from clean_large import MOST_COLORS, cleaned_large, room_for
from folders import outside_repo, refuses_repo

FORMATS = ("PNG", "JPEG", "WEBP")
MOST_PIXELS = 2048 * 2048  # the largest picture a model has sent. A larger one could need more memory than the function has
MOST_SIDE = 2560  # a long, thin picture takes longer than a square one of as many pixels. The longest side sent was 2336
COLORS = 16  # for each person, up to four
MOST_COUNTED = 9999  # people. The drawing step hands on no larger number
SCALED = 1024  # width and height of the scaled copy


class Refused(Exception):
    """This picture can't become a sprite. The message has nothing of the picture in it."""


class Finished(NamedTuple):
    sprite: bytes
    scaled: bytes
    figure: tuple[int, int]  # columns and rows
    problem: str | None  # "height" or "proportions" when the figure is outside its type's limits, such as someone crouching


def finish(raw, kind, people=1):
    """The bytes of a raw picture to the PNGs of a sprite and its scaled copy, in memory only. people is how many the picture shows.

    The number for five or more comes from a model's list, and can be too low. Whoever has eyes stays whatever it says.
    """
    if not 1 <= people <= MOST_COUNTED:
        raise ValueError(f"{people} people")
    try:
        image = Image.open(io.BytesIO(raw), formats=FORMATS)  # reads the size, and decodes nothing yet
    except Exception:
        raise Refused("not a PNG, JPEG or WebP picture") from None
    with image:
        if image.width * image.height > MOST_PIXELS:
            raise Refused(f"over {MOST_PIXELS} pixels")
        if max(image.size) > MOST_SIDE:
            raise Refused(f"a side over {MOST_SIDE} pixels")
        try:
            image.load()
        except Exception:
            raise Refused("a damaged picture") from None
        try:
            sprite, found = cleaned(image, kind) if people == 1 else (cleaned_group if people <= MOST_PEOPLE else cleaned_large)(image, people)
        except NoFigure as why:  # any other error is a fault of the cleanup, for the caller to log
            raise Refused(str(why)) from None
    pixels = np.asarray(Image.open(io.BytesIO(sprite)).convert("RGBA"))
    if people > MOST_PEOPLE:
        broken = broken_large(pixels, room_for(people, *image.size))
    else:
        broken = broken_rules(pixels, CANVASES[kind] if people == 1 else canvas_for(*image.size), COLORS * people)
    if broken:
        raise Refused(f"the sprite breaks a rule: {broken}")
    problem = "height" if not found["right_height"] else "proportions" if not found["right_ratio"] else None
    return Finished(sprite, scaled_up(pixels), tuple(found["figure"]), problem)


def broken_rules(pixels, canvas, colors):
    """What makes this no valid sprite, or None. A figure outside the height or proportions is Finished.problem instead."""
    solid = pixels[..., 3] > 0
    if pixels.shape[:2] != (canvas.height, canvas.width):
        return "size"
    if not np.isin(pixels[..., 3], (0, 255)).all():
        return "half-clear pixels"
    if not solid.any() or solid.all():
        return "no figure or no background"
    if len(np.unique(pixels[solid], axis=0)) > colors:
        return "colors"


def broken_large(pixels, room):
    """The same for a large group, whose sprite is as large as the group itself and may be full of people."""
    solid = pixels[..., 3] > 0
    if pixels.shape[0] > room[0] or pixels.shape[1] > room[1]:
        return "size"
    if not np.isin(pixels[..., 3], (0, 255)).all():
        return "half-clear pixels"
    if not all(side.any() for side in (solid[0], solid[-1], solid[:, 0], solid[:, -1])):
        return "an empty edge"
    if len(np.unique(pixels[solid], axis=0)) > MOST_COLORS:
        return "colors"


def scaled_up(pixels):
    """SCALED square, every sprite pixel one flat square. What the sprite doesn't fill of 1024 is a clear margin."""
    tall, wide = pixels.shape[:2]
    times = SCALED // max(tall, wide)
    big = pixels.repeat(times, 0).repeat(times, 1)
    top, left = (SCALED - big.shape[0]) // 2, (SCALED - big.shape[1]) // 2
    out = np.zeros((SCALED, SCALED, 4), np.uint8)
    out[top:top + big.shape[0], left:left + big.shape[1]] = big
    file = io.BytesIO()
    Image.fromarray(out).save(file, "PNG")
    return file.getvalue()


ROOT = Path(__file__).resolve().parents[2]

# The pixels of the test sprites. They hold the function to the sprites of the machine they were made on: the self-test
# runs on macOS and on GitHub's Linux, and Vercel's is Linux too. A change to the cleanup changes them on purpose.
MADE = {
    "small.png": "069f285136483e40", "small.jpeg": "cf5d8dca8b30096d",
    "tall.png": "1f612c8599462046", "tall.jpeg": "a818beb20222442a",
    "plain.png": "f52f6a60dd434c4c", "plain.jpeg": "2be1c8ee5f469fc2",
    "glasses.png": "e984e42bea4a367a", "glasses.jpeg": "3ab05401f687adb2",
}


def test_pictures():
    """Name, type and bytes of raw pictures as a model could send them, all drawn here."""
    rng = np.random.default_rng(8)
    for name, kind, (cells, solid), size in (("small", "trainer", trainer_figure(72), 12), ("tall", "trainer", trainer_figure(96), 9.5),
                                             ("plain", "overworld", overworld_figure(30, 16), 14),
                                             ("glasses", "overworld", overworld_figure(40, 20, glasses=True), 12)):
        figure, mask = (drifting(part, size, rng, kind == "overworld") for part in (cells, solid))
        raw = np.full((figure.shape[0] + 80, figure.shape[1] + 80, 4), (255, 0, 255, 255), np.uint8)
        raw[40:-40, 40:-40, :3][mask] = figure[mask]
        clear = raw.copy()
        clear[40:-40, 40:-40][~mask] = clear[:40] = clear[-40:] = clear[:, :40] = clear[:, -40:] = 0
        for ending, pixels, options in (("png", raw[..., :3], {}), ("jpeg", raw[..., :3], {"quality": 95}), ("webp", raw[..., :3], {"lossless": True}),
                                        ("clear.png", clear, {})):
            file = io.BytesIO()
            Image.fromarray(pixels).save(file, ending.split(".")[-1], **options)
            yield f"{name}.{ending}", kind, file.getvalue()


def refusal(raw, kind="trainer"):
    try:
        finish(raw, kind)
    except Refused as why:
        return str(why)


def self_test():
    refuses_repo(p, "--out")
    pictures = list(test_pictures())
    finish_test(pictures)
    sweep_test()
    server_test(pictures)
    pins_test()
    print("ok")


def finish_test(pictures):
    written = []
    sys.addaudithook(lambda event, args: written.append(args[0]) if watching and event == "open" and args[2] & (os.O_WRONLY | os.O_RDWR) else None)
    watching, sprites = True, {}
    for name, kind, raw in pictures:
        made, canvas = finish(raw, kind), CANVASES[kind]
        sprite, scaled = (np.asarray(Image.open(io.BytesIO(data)).convert("RGBA")) for data in (made.sprite, made.scaled))
        sprites[name] = hashlib.sha256(sprite.tobytes()).hexdigest()[:16]
        assert sprite.shape == (canvas.height, canvas.width, 4) and set(np.unique(sprite[..., 3])) == {0, 255}, name
        assert len(np.unique(sprite[sprite[..., 3] > 0], axis=0)) <= COLORS, name
        assert canvas.limits[0] <= made.figure[1] <= canvas.limits[1], (name, made.figure)
        # Each sprite pixel is a square of one color, and the rest is clear.
        side = SCALED // canvas.width
        edge = (SCALED - side * canvas.width) // 2
        inner = scaled[edge:SCALED - edge, edge:SCALED - edge]
        assert scaled.shape == (SCALED, SCALED, 4) and scaled[..., 3].sum() == inner[..., 3].sum(), name
        assert (inner.reshape(canvas.height, side, canvas.width, side, 4) == sprite[:, None, :, None]).all(), name
    group_test()
    finish(pictures[0][2], "trainer", MOST_PEOPLE + 1)
    watching = False
    assert not written, ("a file was written", written)
    for name in {name.split(".")[0] for name in sprites}:  # a lossless copy of a picture gives the same sprite
        assert sprites[f"{name}.png"] == sprites.pop(f"{name}.webp") == sprites.pop(f"{name}.clear.png"), name
    assert sprites == MADE, f"other pixels than on the machine that made MADE: {json.dumps(sprites, indent=4)}"

    def picture(pixels, ending="png"):
        file = io.BytesIO()
        Image.fromarray(np.asarray(pixels, np.uint8)).save(file, ending)
        return file.getvalue()

    good = pictures[0][2]
    assert refusal(b"no picture") == refusal(picture(np.zeros((9, 9, 3)), "gif")) == "not a PNG, JPEG or WebP picture"
    assert refusal(good[:len(good) // 2]) == "a damaged picture"
    assert refusal(picture(np.zeros((2049, 2048, 3)))) == f"over {MOST_PIXELS} pixels"
    assert refusal(picture(np.zeros((9, MOST_SIDE + 1, 3)))) == f"a side over {MOST_SIDE} pixels"
    for flat in (np.full((300, 200, 3), 90), np.zeros((300, 200, 4)), np.zeros((1, 1, 3))):
        assert refusal(picture(flat)) == "no figure in the picture", flat.shape
    # A figure this wide fits 80 columns only with too few rows. The local test flow calls that a problem too.
    wide = np.asarray(Image.open(io.BytesIO(good))).repeat(3, 1)
    made = finish(picture(wide), "trainer")
    assert made.figure[0] <= 80 and made.figure[1] < 76 and made.problem == "height", (made.figure, made.problem)
    assert finish(good, "trainer").problem is None
    # In so few rows, one column is already more than the 5% that proportions may be off.
    assert finish(next(raw for name, _, raw in pictures if name == "plain.png"), "overworld").problem == "proportions"
    # A figure with no blocks to find is still a figure, so this is no refusal but a fault to log.
    blob = np.full((200, 80, 3), (255, 0, 255))
    blob[40:-40, 20:-20] = 90
    try:
        finish(picture(blob), "trainer")
        raise AssertionError("a flat shape became a sprite")
    except ValueError as fault:
        assert not isinstance(fault, NoFigure), fault


def person(tall, shirt, trousers, rng):
    """A person of 22 by tall cells with a black outline, a head of 19 rows and two shades of each color, and the mask."""
    cells, head, waist = np.empty((tall, 22, 3), np.uint8), 19, 19 + (tall - 19) // 2
    for part, color in ((np.s_[:head], HAIR), (np.s_[head:waist], shirt), (np.s_[waist:], trousers)):
        cells[part] = color
    shaded = rng.random((tall, 22)) < 0.4
    cells[shaded] = cells[shaded] * 0.75
    cells[6:17, 4:18] = SKIN
    for x in (6, 13):
        cells[9:12, x], cells[9:12, x + 1] = WHITE, BLACK
    cells[14, 9:13] = (150, 60, 50)
    cells[[0, -1]] = cells[:, [0, -1]] = BLACK
    return cells


CLOTHES = (((200, 40, 40), (60, 90, 150)), ((40, 160, 60), (120, 90, 60)), ((230, 190, 60), (90, 90, 95)), ((90, 170, 200), (40, 90, 70)))


def drawn_group(size, block, people, *extras):
    """A raw picture of this size, and the sprite's cells it was drawn from. people are (first column, rows below the feet, rows)."""
    rng = np.random.default_rng(5)
    scene = np.zeros((size[1] // block, size[0] // block, 4), np.uint8)
    for (left, below, tall), clothes in zip(people, CLOTHES):
        scene[len(scene) - below - tall:len(scene) - below, left:left + 22] = np.dstack([person(tall, *clothes, rng), np.full((tall, 22), 255)])
    for left, cells in extras:  # others on the lowest row: the first column and the cells of each
        scene[-len(cells):, left:left + cells.shape[1]] = np.dstack([cells, np.full(cells.shape[:2], 255)])
    big = scene.repeat(block, 0).repeat(block, 1)
    raw = np.full((size[1], size[0], 3), (255, 0, 255), np.uint8)
    raw[:len(big), :big.shape[1]][big[..., 3] > 0] = big[big[..., 3] > 0][:, :3]
    file = io.BytesIO()
    Image.fromarray(raw).save(file, "PNG")
    return file.getvalue(), crop(scene)


def ball(side):
    """A plain thing without eyes, drawn without blocks."""
    return np.full((side, side, 3), (240, 140, 40), np.uint8)


def alike(cells, drawn):
    """Whether these are the drawn cells, but for the steps of the colors and the black of the outline."""
    clear = drawn[..., 3] == 0
    return cells.shape == drawn.shape and (clear == (cells[..., 3] == 0)).all() and (np.abs(cells[..., :3].astype(int) - drawn[..., :3]).max(axis=2) < 16)[~clear].all()


def group_test():
    """Several people: everybody stays as drawn while they fit, and no row or column goes through a face when they don't."""
    def finished(raw, people):
        made = finish(raw, "trainer", people)
        return made, *(np.asarray(Image.open(io.BytesIO(data)).convert("RGBA")) for data in (made.sprite, made.scaled))

    square, wide, tall = (1024, 1024), (1536, 1024), (1024, 1536)
    shoulders = [(20, 0, 80), (20, 80, 45)]
    for size, canvas, people in ((square, (96, 96), [(10, 0, 88), (50, 0, 50)]), (square, (96, 96), [(10, 0, 84), (32, 10, 60)]),
                                 (square, (96, 96), [(0, 0, 90), (22, 0, 70), (44, 5, 60), (66, 0, 48)]),
                                 (wide, (144, 96), [(5, 0, 90), (80, 0, 60)]), (wide, (144, 96), [(30, 0, 76), (52, 0, 82)]),
                                 (wide, (144, 96), [(0, 0, 88), (22, 20, 50), (70, 0, 80), (110, 6, 45)]),
                                 (tall, (96, 136), [(10, 0, 120), (50, 0, 80)]), (tall, (96, 136), shoulders),
                                 (tall, (96, 136), [*shoulders, (50, 0, 90), (72, 0, 60)])):
        raw, drawn = drawn_group(size, 10, people)
        made, sprite, scaled = finished(raw, len(people))
        case = size, people, made.figure
        assert sprite.shape == (canvas[1], canvas[0], 4) and set(np.unique(sprite[..., 3])) == {0, 255}, case
        assert alike(crop(sprite), drawn), (case, "somebody moved, or lost a cell or a color")
        rows, columns = (np.flatnonzero(sprite[..., 3].any(axis=axis)) for axis in (1, 0))
        assert rows[-1] == max(canvas[1] - 3, len(drawn) - 1) and abs(columns[0] + columns[-1] + 1 - canvas[0]) <= 1, (case, "feet or middle", rows[-1], columns)
        assert (COLORS if len(people) == 4 else 0) < len(np.unique(sprite[sprite[..., 3] > 0], axis=0)) <= COLORS * len(people) and made.problem is None, case
        # The scaled copy is the whole sprite in squares, in the middle.
        side = SCALED // max(canvas)
        top, left = ((SCALED - side * length) // 2 for length in (canvas[1], canvas[0]))
        expected = np.zeros((SCALED, SCALED, 4), np.uint8)
        expected[top:top + side * canvas[1], left:left + side * canvas[0]] = sprite.repeat(side, 0).repeat(side, 1)
        assert side >= 7 and np.array_equal(scaled, expected), case

    # More rows or columns than the canvas has: faces at different heights and places stay whole, and everybody shrinks alike.
    for size, block, people in ((square, 9, [(10, 0, 106), (32, 20, 60), (70, 0, 45)]), (wide, 9, [(0, 0, 100), (50, 30, 60), (72, 0, 80), (140, 0, 50)]),
                                (wide, 9, [(10, 0, 113), (50, 0, 80)]), (tall, 10, [(0, 0, 150), (22, 0, 120), (60, 40, 50)])):
        raw, drawn = drawn_group(size, block, people)
        made, sprite, _ = finished(raw, len(people))
        case = size, people, made.figure
        assert made.figure[0] in (sprite.shape[1], sprite.shape[1] - 1) or made.figure[1] in (len(sprite), len(sprite) - 1), (case, "smaller than it has to be")
        assert made.problem is None, (case, made.problem)
        for left, below, rows in people:
            top = len(drawn) - below - rows
            face = drawn[top + 8:top + 16, left - people[0][0] + 5:left - people[0][0] + 17]
            views = np.lib.stride_tricks.sliding_window_view(sprite[..., :3].astype(int), (*face.shape[:2], 3))[:, :, 0]
            assert (np.abs(views - face[..., :3]).max(axis=(2, 3, 4)) < 16).any(), (case, "a line went through the face of", left, below, rows)

    # A speck beside two people goes, as beside one. A ball is too large for that, and has no blocks to tell its size by.
    for side, stays in ((8, False), (14, True)):
        raw, drawn = drawn_group(wide, 10, [(10, 0, 88), (40, 0, 60)], (90, ball(side)))
        _, sprite, _ = finished(raw, 2)
        left, expected = crop(sprite), drawn if stays else crop(drawn[:, :60])
        assert alike(left[:, :52], drawn[:, :52]) and np.array_equal(left[..., 3], expected[..., 3]), (side, "the wrong things stayed")

    # Three who touch: a thing apart is measured against one of them, and takes none of their colors.
    for things in ([(90, ball(16))], [(80, ball(18)), (110, ball(18))]):
        raw, drawn = drawn_group(wide, 10, [(0, 0, 88), (22, 0, 84), (44, 0, 88)], *things)
        left = crop(finished(raw, 3)[1])
        assert np.array_equal(left[..., 3], drawn[..., 3]) and alike(left[:, :66], drawn[:, :66]), (things, "beside three who touch")

    # A small child apart from three who touch stays, whatever else is larger, and also when the caller counts too few people.
    child = person(23, *CLOTHES[3], np.random.default_rng(5))[:, 5:17]
    raw, drawn = drawn_group(wide, 10, [(0, 0, 88), (22, 0, 84), (44, 0, 88)], (70, ball(20)), (94, ball(20)), (118, child))
    for people in (4, 2):
        left = crop(finished(raw, people)[1])
        assert np.array_equal(left[..., 3], drawn[..., 3]), (people, "a child taken for a speck")

    # A loop too thin to fill a block goes too, and nobody goes with it.
    raw, drawn = drawn_group(wide, 10, [(10, 0, 30), (40, 0, 28)])
    loop, file = Image.open(io.BytesIO(raw)), io.BytesIO()
    ImageDraw.Draw(loop).ellipse((850, 200, 1450, 800), outline=(40, 90, 200), width=2)
    loop.save(file, "PNG")
    assert alike(crop(finished(file.getvalue(), 2)[1]), drawn), "a thin loop changed the sprite"

    # A stroke a few pixels thick and of two colors is too thin to find blocks in, and it is no end of the others.
    raw, _ = drawn_group(wide, 10, [(10, 0, 50), (32, 0, 46)])
    stroke, file = np.array(Image.open(io.BytesIO(raw))), io.BytesIO()
    stroke[100:104, 50:1450] = (40, 90, 200)
    stroke[102:104, 50:1450] = (240, 140, 40)
    Image.fromarray(stroke).save(file, "PNG")
    finished(file.getvalue(), 4)

    # Each ring is a figure whose box is nearly the whole picture, and reading all of those takes too long.
    rings = np.full((1024, 1024, 3), (255, 0, 255), np.uint8)
    for edge in range(20, 160, 40):
        rings[edge:-edge, edge:-edge] = (40, 90, 200)
        rings[edge + 20:-edge - 20, edge + 20:-edge - 20] = (255, 0, 255)
    file = io.BytesIO()
    Image.fromarray(rings).save(file, "PNG")
    try:
        finish(file.getvalue(), "trainer", 4)
        raise AssertionError("figures inside one another")
    except Refused as why:
        assert str(why) == "figures inside one another", why

    for people in (0, MOST_COUNTED + 1):
        try:
            finish(raw, "trainer", people)
            raise AssertionError(f"a sprite of {people} people")
        except ValueError:
            pass


def holds(sprite, cells):
    """Whether these drawn cells are somewhere in the sprite, but for the steps of the colors."""
    views = np.lib.stride_tricks.sliding_window_view(sprite[..., :3].astype(int), (*cells.shape[:2], 3))[:, :, 0]
    return (np.abs(views - cells[..., :3]).max(axis=(2, 3, 4)) < 16).any()


def sweep_test(scenes=20):
    """Random groups of up to four, for the cases nobody thought of: people apart or touching, a small child, plain things and thin strokes.
    Nothing ends in an error, every adult's face is whole and the child's eyes are there."""
    rng = np.random.default_rng(7)
    for number in range(scenes):
        block = int(rng.choice((8, 9, 10)))
        wide, high = 1536 // block, 1024 // block
        x, people, extras, child = 0, [], [], None
        tall = int(rng.integers(70, high - 2))
        for _ in range(int(rng.integers(2, 5))):
            if x + 22 > wide - 2:
                break
            people.append((x, 0, int(rng.integers(45, tall + 1)) if people else tall))
            x += 22 + int(rng.choice((0, 0, 3, 8)))
        if rng.random() < 0.5 and len(people) < 4 and x + 16 < wide:
            child = person(int(rng.integers(20, 25)), *CLOTHES[3], np.random.default_rng(1))[:, 5:17]
            extras.append((x + 2, child))
            x += 16
        for _ in range(int(rng.integers(0, 3))):
            side = int(rng.integers(16, 22))
            if x + side + 4 < wide:
                extras.append((x + 2, ball(side)))
                x += side + 4
        raw, drawn = drawn_group((1536, 1024), block, people, *extras)
        if rng.random() < 0.3:
            pixels, thick = np.array(Image.open(io.BytesIO(raw))), int(rng.integers(1, 9))
            if (pixels[2:2 + thick, 40:1400] == (255, 0, 255)).all():  # above everybody
                pixels[2:2 + thick, 40:1400] = (40, 90, 200)
                pixels[2 + thick // 2:2 + thick, 40:1400] = (240, 140, 40)
                file = io.BytesIO()
                Image.fromarray(pixels).save(file, "PNG")
                raw = file.getvalue()
        case = "scene", number, people, len(extras)
        try:
            made = finish(raw, "trainer", len(people) + (child is not None))
        except Refused:
            continue
        except Exception as error:
            raise AssertionError(case, "ended in", type(error).__name__) from error
        sprite = np.asarray(Image.open(io.BytesIO(made.sprite)).convert("RGBA"))
        for left, _, rows in people:
            top = len(drawn) - rows
            assert holds(sprite, drawn[top + 8:top + 16, left + 5:left + 17]), (case, "the face is not whole of", left, rows)
        assert child is None or holds(sprite, child[9:12, 1:11]), (case, "the child's eyes are gone")


def server_test(pictures):
    """api/finish.py over HTTP gives what clean.py writes, and turns away what it should."""
    spec = spec_from_file_location("api_finish", ROOT / "api/finish.py")
    api = module_from_spec(spec)
    spec.loader.exec_module(api)
    server = ThreadingHTTPServer(("127.0.0.1", 0), api.handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    before, os.environ["TYPESAFE_API_KEY"] = os.environ.get("TYPESAFE_API_KEY"), "test key"
    # As lib/finish.test.ts has it, so both sides make the same one.
    allowed = {"Authorization": "Bearer 6a4dab5902c10166f1d437ad1047a56eeec62d6dc254e137f03a1789beba33e7"}

    def ask(raw, headers=allowed, people=""):
        request = urllib.request.Request(f"http://127.0.0.1:{server.server_port}/api/finish{people}", raw, headers)
        try:
            with urllib.request.urlopen(request) as reply:
                return reply.status, json.load(reply)
        except urllib.error.HTTPError as reply:
            return reply.code, json.load(reply)

    with tempfile.TemporaryDirectory() as tmp:
        for name, kind, raw in pictures:
            if kind != "trainer":  # the only type the site makes
                continue
            file = Path(tmp, name)
            file.write_bytes(raw)
            clean(file, kind, Path(tmp))
            script = Path(tmp, f"{file.stem}.png").read_bytes()
            status, body = ask(raw)
            assert status == 200 and base64.b64decode(body["sprite"]) == script, (name, status, "not what the script writes")
            assert base64.b64decode(body["scaled"]) == finish(raw, kind).scaled and body["problem"] is None, name
    # How many people there are follows the address.
    several, _ = drawn_group((1536, 1024), 10, [(10, 0, 88), (50, 0, 50)])
    for people in (2, 21):
        status, body = ask(several, people=f"?people={people}")
        assert status == 200 and base64.b64decode(body["sprite"]) == finish(several, "trainer", people).sprite, (people, status)
    for wrong in ("0", "10000", "-5", "", "two", "02", "2&people=3", "more", "%D9%A5", "5%0A"):  # the last two are 5 in Arabic digits, and a line end after it
        assert ask(b"raw", people=f"?people={wrong}") == (400, {"error": "a wrong number of people"}), wrong
    # The body is refused unread, so these are short.
    for headers in ({}, {"Authorization": "Bearer "}, {"Authorization": "Bearer nope"}, {"Authorization": allowed["Authorization"][7:]}):
        assert ask(b"raw", headers=headers)[0] == 401, headers
    assert ask(b"raw", headers=allowed | {"Content-Length": "-1"})[0] == 411
    assert ask(b"raw", headers=allowed | {"Content-Length": str(api.MOST_BYTES + 1)})[0] == 413
    api.MOST_WAIT = 0.1
    with api.ONE_AT_A_TIME:
        assert ask(b"no picture") == (503, {"error": "busy"})
    assert ask(b"no picture") == (422, {"error": "not a PNG, JPEG or WebP picture"})
    del os.environ["TYPESAFE_API_KEY"]
    assert ask(b"raw", headers={"Authorization": "Bearer None"})[0] == ask(b"raw")[0] == 401, "open without a key"
    if before is not None:
        os.environ["TYPESAFE_API_KEY"] = before
    server.shutdown()


def pins_test():
    """The scripts that make sprites use the library versions of the site's functions."""
    wanted = {line.strip() for line in (ROOT / "requirements.txt").read_text().splitlines() if line.strip() and line[0] != "#"}
    calls = {line for line in wanted if line.startswith("requests==")}
    for name in ("clean", "clean_large", "one_cleanup", "finish", "one_sprite", "draw"):
        header = re.search(r"^# dependencies = (\[.*\])$", Path(__file__).with_name(f"{name}.py").read_text(), re.M)
        missing = wanted - set(json.loads(header[1])) - (set() if name in ("one_sprite", "draw") else calls)
        assert not missing, f"{name}.py: its header lacks {sorted(missing)} of requirements.txt"


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--raw", type=Path)
    p.add_argument("--type", choices=list(CANVASES))
    p.add_argument("--people", type=int, default=1)
    p.add_argument("--out", type=outside_repo)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    elif not (args.raw and args.type and args.out):
        p.error("--raw, --type and --out are required")
    elif not 1 <= args.people <= MOST_COUNTED:
        p.error(f"--people is 1 to {MOST_COUNTED}")
    else:
        try:
            made = finish(args.raw.read_bytes(), args.type, args.people)
        except Refused as why:
            raise SystemExit(f"No sprite: {why}")
        args.out.mkdir(parents=True, exist_ok=True)
        for name in ("sprite", "scaled"):
            (args.out / f"{name}.png").write_bytes(getattr(made, name))
        if made.problem:
            print(f"The figure of {made.figure[0]} x {made.figure[1]} is outside the limits: {made.problem}")
