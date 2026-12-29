# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==13.0.0", "numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Two slow checks of finish() for five or more people, on pictures made here. No model calls.

  uv run large_check.py --sweep [--scenes 120] [--first 0]
      random groups: everybody stays, whatever number of people comes with the picture, and the background goes
  uv run large_check.py --limits
      the pictures found that take the most time and memory, against LIMITS
  uv run large_check.py --self-test
      a few scenes, and that both checks notice a fault

.github/local-checks runs the first two on a pull request's head. GitHub runs only the self-test, so that stays short.
A scene's number is its seed: --first 12 --scenes 1 runs scene 12 again.
"""
import argparse, io, os, resource, sys, time
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context

import numpy as np
from PIL import Image

import clean_large
import finish as f
from clean_large import KEYS, SHIRTS

BACKGROUNDS = (*KEYS, (250, 250, 250), (128, 128, 128), (90, 140, 220))
BRIGHT = ((30, 230, 50), (230, 30, 220))  # clothes near the backgrounds asked for
MOST_OFF = 0.05  # how much of the sprite may be clear that wasn't in the scene, or the other way round
# Scenes that lose somebody today. A scene that no longer does fails the sweep until it is taken out here.
# Each is a child in blocks a third as large as those of the others, so its eyes don't show on the shared grid.
KNOWN = 112, 544
# Processor seconds and megabytes for one picture. Seconds on the clock would grow with whatever else the computer does.
# These pictures take up to 9 and 1220 on a Ryzen 7 9800X3D with Linux, and 9 and 1320 on an M1 Max with macOS.
# The function stops at 60 seconds and has 2048 MB.
LIMITS = 30, 1500


def png(pixels):
    file = io.BytesIO()
    Image.fromarray(np.asarray(pixels, np.uint8)).save(file, "PNG")
    return file.getvalue()


def scene(number):
    """A group of large and small people who stand apart or touch, and never cover one another: the raw picture, its cells and where each person is."""
    rng = np.random.default_rng(number)
    (width, height), block = ((2304, 1152), (1536, 1536), (1536, 768))[rng.integers(3)], int(rng.integers(4, 7))
    key = BACKGROUNDS[rng.integers(len(BACKGROUNDS))]
    bright = key not in KEYS and rng.random() < 0.6
    cells = np.zeros((height // block, width // block, 4), np.uint8)
    boxes, most = [], min(240, len(cells) - 4)
    if rng.random() < 0.5:  # a few children behind people close by, whose own blocks are coarser: a child's share of the pixels is the smallest
        times, tallest, large, small = int(rng.integers(2, 4)), most, int(rng.integers(4, 12)), int(rng.integers(1, 9))
    else:
        times, tallest, large, small = 1, int(rng.integers(60, most)), int(rng.integers(3, 25)), int(rng.integers(2, 25))
    for n in range(large + small):
        tall = int(rng.integers(tallest // 2, tallest + 1) if n < large else rng.integers(20, 41))
        shirt = BRIGHT[rng.integers(2)] if bright and n < large and rng.random() < 0.3 else SHIRTS[rng.integers(len(SHIRTS))]
        each = times if n < large else 1
        person = f.person(tall // each, shirt, (60, 90, 150), rng).repeat(each, 0).repeat(each, 1)
        if tall < 30:
            person = person[:, 5:17]  # a child's shoulders are narrower
        tall, wide = person.shape[:2]
        for _ in range(50):
            top, left = int(rng.integers(2, len(cells) - tall - 1)), int(rng.integers(2, cells.shape[1] - wide - 1))
            if not cells[top:top + tall, left:left + wide, 3].any():
                cells[top:top + tall, left:left + wide] = np.dstack([person, np.full((tall, wide), 255)])
                boxes.append((top, left, tall, wide))
                break
    big = cells.repeat(block, 0).repeat(block, 1)
    raw = np.full((height, width, 3), key, np.uint8)
    raw[:len(big), :big.shape[1]][big[..., 3] > 0] = big[big[..., 3] > 0][:, :3]
    said = max(5, round(len(boxes) * 2 ** rng.uniform(-1, 1)))
    return raw, cells, boxes, said, key


class Plain(Exception):
    """The cleanup failed or ran out of time, and the picture was only scaled down. finish() gives that sprite without a word."""


def finished(raw, people):
    """What finish() gives, or Plain."""
    usual, plain = f.cleaned_large, []

    def noted(*args):
        sprite, found = usual(*args)
        plain.append(found["plain"])
        return sprite, found

    f.cleaned_large = noted
    try:
        made = f.finish(raw, "trainer", people)
    finally:
        f.cleaned_large = usual
    if plain != [False]:
        raise Plain("scaled down in a plain way")
    return made


def fault(number):
    """What is wrong with the sprite of this scene, or None."""
    raw, cells, boxes, said, key = scene(number)
    about = f"scene {number}: {len(boxes)} people, counted as {said}, on {key}"
    try:
        made = finished(png(raw), said)
    except Exception as error:
        return f"{about}: {type(error).__name__}: {error}"
    solid = np.asarray(Image.open(io.BytesIO(made.sprite)).convert("RGBA"))[..., 3] > 0
    drawn = f.crop(cells)[..., 3] > 0
    ys, xs = np.where(cells[..., 3] > 0)
    down, across = len(solid) / len(drawn), solid.shape[1] / drawn.shape[1]
    gone = []
    for top, left, tall, wide in boxes:
        y, x = int((top + tall / 2 - ys.min()) * down), int((left + wide / 2 - xs.min()) * across)
        if not solid[y, max(0, x - 1):x + 2].any():
            gone.append((top, left, tall))
    if gone:
        return f"{about}: {len(gone)} gone, the first at row, column and height {gone[0]}"
    if abs(solid.mean() - drawn.mean()) > MOST_OFF:
        return f"{about}: {solid.mean():.0%} of the sprite is drawn, and {drawn.mean():.0%} of the scene"


def sweep(first, scenes):
    """Whether every scene is right, but for those in KNOWN."""
    numbers, right = range(first, first + scenes), True
    with ProcessPoolExecutor(min(4, os.cpu_count())) as pool:
        for number, wrong in zip(numbers, pool.map(fault, numbers)):
            if number in KNOWN and not wrong:
                right = False
                print(f"scene {number} is right now: take it out of KNOWN")
            elif number in KNOWN and ": 1 gone" in wrong:
                print(f"known, {wrong}")
            elif wrong:
                right = False
                print(f"WRONG, {wrong}")
    print(f"{scenes} scenes from {first} on")
    return right


def faces(rows, uneven=0.0):
    """As many pairs of eyes as fit in the largest picture, in blocks of 4 pixels, with eyes of this many rows."""
    skin, dark = (230, 170, 130), (20, 20, 20)
    face = np.full((rows + 2, 6, 3), skin, np.uint8)
    face[:rows, [1, 4]] = dark
    cells = np.tile(face, (508 // len(face) + 1, 508 // 6 + 1, 1))[:508, :508]
    cells = cells * np.random.default_rng(3).uniform(1 - uneven, 1, (508, 508, 1))
    raw = np.full((2048, 2048, 3), KEYS[0], np.uint8)
    raw[8:-8, 8:-8] = cells.repeat(4, 0).repeat(4, 1)
    return raw


def noise(height, width):
    return np.random.default_rng(3).integers(0, 256, (height, width, 3))


WORST = {
    "random pixels, square": lambda: (noise(2048, 2048), 5),
    "random pixels, wide": lambda: (noise(1638, 2560), f.MOST_COUNTED),
    "faces everywhere": lambda: (faces(3), f.MOST_COUNTED),
    "uneven faces everywhere": lambda: (faces(2, 0.2), f.MOST_COUNTED),
}
FOR_SELF_TEST = {
    "a usual group": lambda: (scene(0)[0], scene(0)[3]),
    "a shape without blocks": lambda: (np.where(np.pad(np.ones((300, 600, 1), bool), ((100, 100), (100, 100), (0, 0))), 90, KEYS[0]), 5),
}


def cost(name):
    """Whether the cleanup gave up, the processor seconds finish() takes for this picture, and the most megabytes this process has had."""
    pixels, people = (WORST | FOR_SELF_TEST)[name]()
    raw, start = png(pixels), time.process_time()
    try:
        finished(raw, people)
        plain = False
    except Plain:
        plain = True
    seconds = time.process_time() - start
    return plain, seconds, resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // (1 << 20 if sys.platform == "darwin" else 1 << 10)


def limits(names=WORST, most=LIMITS):
    """Whether each picture is cleaned up within both limits."""
    os.environ["OPENBLAS_NUM_THREADS"] = "1"  # waiting threads would count as work
    # macOS keeps large blocks that were freed for the next ones, and counts them as in use: 2180 MB for what takes 1320.
    # Linux, which the site's function runs on, gives them back. This has macOS do the same. It is read when a process starts.
    os.environ["MallocLargeCache"] = "0"
    within = True
    # One after the other, each in a new process, because the most memory a process has had never goes down.
    with ProcessPoolExecutor(1, mp_context=get_context("spawn"), max_tasks_per_child=1) as pool:
        for name, (plain, seconds, megabytes) in zip(names, pool.map(cost, names)):
            over = seconds > most[0] or megabytes > most[1]
            within &= not (over or plain)
            print(f"{'OVER THE LIMIT, ' if over else ''}{name}: {seconds:.1f} of {most[0]} s, {megabytes} of {most[1]} MB{', GAVE UP and only scaled it down' if plain else ''}", flush=True)
    return within


def self_test():
    for number in range(3):
        assert not (wrong := fault(number)), wrong
    finish, (_, cells, boxes, _, key) = f.finish, scene(0)
    top, left, tall, wide = min(boxes, key=lambda box: box[2] * box[3])

    def without_one(raw, kind, people):
        pixels = np.array(Image.open(io.BytesIO(raw)))
        block = pixels.shape[0] // len(cells)
        pixels[top * block:(top + tall) * block, left * block:(left + wide) * block] = key
        return finish(png(pixels), kind, people)

    def filled(raw, kind, people):
        made = finish(raw, kind, people)
        pixels = np.array(Image.open(io.BytesIO(made.sprite)).convert("RGBA"))
        pixels[..., 3] = 255
        return made._replace(sprite=png(pixels))

    try:
        for broken, says in ((without_one, " 1 gone"), (filled, "100% of the sprite is drawn")):
            f.finish = broken
            assert says in (fault(0) or ""), (says, "not noticed", fault(0))
    finally:
        f.finish = finish
    # A cleanup that fails is quick and keeps everybody, so only this tells.
    seconds, clean_large.MOST_SECONDS = clean_large.MOST_SECONDS, -1
    try:
        assert "Plain" in (fault(0) or ""), "the sweep didn't notice a cleanup that failed"
    finally:
        clean_large.MOST_SECONDS = seconds
    assert not limits(["a shape without blocks"]), "the limits didn't notice a cleanup that failed"
    usual = ["a usual group"]
    assert limits(usual) and not limits(usual, (0, LIMITS[1])) and not limits(usual, (LIMITS[0], 1)), "a limit that isn't held"
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    what = p.add_mutually_exclusive_group(required=True)
    what.add_argument("--sweep", action="store_true")
    what.add_argument("--limits", action="store_true")
    what.add_argument("--self-test", action="store_true")
    p.add_argument("--scenes", type=int, default=120)
    p.add_argument("--first", type=int, default=0)
    args = p.parse_args()
    if args.self_test:
        self_test()
    else:
        sys.exit(not (limits() if args.limits else sweep(args.first, args.scenes)))
