# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==13.0.0", "numpy==2.5.5", "scipy==1.18.1"]
# ///
"""The finish step: any raw picture to a sprite that keeps the rules of its type, and a scaled copy. No model calls.

  uv run finish.py --raw FILE --type trainer --out DIR
      writes DIR/sprite.png and DIR/scaled.png
  uv run finish.py --self-test
      checks it, and api/finish.py, on generated pictures

The site runs finish() in api/finish.py. The cleanup is the standard one of clean.py, which /cleanup and the local
test flow run too.
"""
import argparse, base64, hashlib, io, json, os, re, sys, tempfile, threading, urllib.error, urllib.request
from http.server import ThreadingHTTPServer
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from typing import NamedTuple

import numpy as np
from PIL import Image

from clean import CANVASES, NoFigure, clean, cleaned, drifting, overworld_figure, trainer_figure
from folders import outside_repo, refuses_repo

FORMATS = ("PNG", "JPEG", "WEBP")
MOST_PIXELS = 2048 * 2048  # the largest picture a model has sent. A larger one could need more memory than the function has
MOST_SIDE = 2560  # a long, thin picture takes longer than a square one of as many pixels. The longest side sent was 2336
COLORS = 16
SCALED = 1024  # width and height of the scaled copy


class Refused(Exception):
    """This picture can't become a sprite. The message has nothing of the picture in it."""


class Finished(NamedTuple):
    sprite: bytes
    scaled: bytes
    figure: tuple[int, int]  # columns and rows
    problem: str | None  # "height" or "proportions" when the figure is outside its type's limits, such as someone crouching


def finish(raw, kind):
    """The bytes of a raw picture to the PNGs of a sprite and its scaled copy, in memory only."""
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
            sprite, found = cleaned(image, kind)
        except NoFigure as why:  # any other error is a fault of the cleanup, for the caller to log
            raise Refused(str(why)) from None
    pixels = np.asarray(Image.open(io.BytesIO(sprite)).convert("RGBA"))
    broken = broken_rules(pixels, kind)
    if broken:
        raise Refused(f"the sprite breaks a rule: {broken}")
    problem = "height" if not found["right_height"] else "proportions" if not found["right_ratio"] else None
    return Finished(sprite, scaled_up(pixels), tuple(found["figure"]), problem)


def broken_rules(pixels, kind):
    """What makes this no valid sprite, or None. A figure outside the height or proportions is Finished.problem instead."""
    canvas, solid = CANVASES[kind], pixels[..., 3] > 0
    if pixels.shape[:2] != (canvas.height, canvas.width):
        return "size"
    if not np.isin(pixels[..., 3], (0, 255)).all():
        return "half-clear pixels"
    if not solid.any() or solid.all():
        return "no figure or no background"
    if len(np.unique(pixels[solid], axis=0)) > COLORS:
        return "colors"


def scaled_up(pixels):
    """SCALED square, every sprite pixel one flat square. What 80 doesn't fill of 1024 is a clear margin."""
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
    "small.png": "f980b3f8114ffb5f", "small.jpeg": "dcea21167ee297f5",
    "tall.png": "eb0c0d21385c386e", "tall.jpeg": "2f88827761b8b166",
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

    def ask(raw, headers=allowed):
        request = urllib.request.Request(f"http://127.0.0.1:{server.server_port}/api/finish", raw, headers)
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
    for name in ("clean", "one_cleanup", "finish", "one_sprite", "draw"):
        header = re.search(r"^# dependencies = (\[.*\])$", Path(__file__).with_name(f"{name}.py").read_text(), re.M)
        missing = wanted - set(json.loads(header[1])) - (set() if name in ("one_sprite", "draw") else calls)
        assert not missing, f"{name}.py: its header lacks {sorted(missing)} of requirements.txt"


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--raw", type=Path)
    p.add_argument("--type", choices=list(CANVASES))
    p.add_argument("--out", type=outside_repo)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    elif not (args.raw and args.type and args.out):
        p.error("--raw, --type and --out are required")
    else:
        try:
            made = finish(args.raw.read_bytes(), args.type)
        except Refused as why:
            raise SystemExit(f"No sprite: {why}")
        args.out.mkdir(parents=True, exist_ok=True)
        for name in ("sprite", "scaled"):
            (args.out / f"{name}.png").write_bytes(getattr(made, name))
        if made.problem:
            print(f"The figure of {made.figure[0]} x {made.figure[1]} is outside the limits: {made.problem}")
