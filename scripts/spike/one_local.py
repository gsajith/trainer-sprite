# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "requests", "numpy", "scipy"]
# ///
"""One trainer sprite from the local open model for the Match tab's test flow (lib/generator.ts runs this):
the photo's saved trait list and the mannequin -> raw picture -> cleaned sprite. It costs nothing and calls no gateway.

  LOCAL_SPRITE_COMMAND=... uv run one_local.py --folder DIR --photo ID --mannequin 2.1 < PHOTO.jpg
  uv run one_local.py --self-test

The model runs on another computer, behind the command that LOCAL_SPRITE_COMMAND names:

  COMMAND --job job.json --photo photo.png [--start start.png] --out out.png

It exits 0 with the picture written. Otherwise it says why in one line on stderr, with 3 when the computer doesn't
answer and 4 when it is busy with something else. The page tries again by itself after a 4. DIR and the results are those of
one_sprite.py, which reads the trait list from the photo, so that one runs first.
"""
import argparse, json, os, shutil, subprocess, sys, tempfile, time
from datetime import datetime
from pathlib import Path

import generate as g
from clean import trainer_figure
from folders import outside_repo, refuses_repo
from one_sprite import Stop, finish, write
from PIL import Image

SIDE = 768  # the model was trained on sprite pixels of 8 by 8
LONGEST = 300  # seconds a picture may take, loading the model included
SETTINGS = {"size": SIDE, "steps": 28, "guidance": 7, "style_strength": 1.0, "redraw": 0.85, "adapter_strength": 0}
OFF, BUSY = 3, 4
AVOID = ("photo, realistic, 3d, blurry, cropped, cut off feet, close-up, portrait, two people, text, watermark, "
         "scenery, ground, shadow")
TRAITS = ("hair", "headwear", "glasses", "facial_hair", "skin_tone", "top", "bottoms", "shoes", "carried_or_worn_item")


class Busy(Stop):
    """Worth another try in a while."""


def words(traits):
    """The model reads 77 tokens at most, so this is a list and what matters most comes first."""
    ending = {"hair": " hair", "skin_tone": " skin"}
    said = [f"{traits[name]}{ending.get(name, '')}" for name in TRAITS if traits[name] and traits[name].lower() != "none"]
    return ", ".join(["pixel art, 1 person, full body, standing", *said, "simple white background"])


def square(picture):
    """The whole picture on a white square, so nothing is cut off."""
    picture = picture.convert("RGB")
    picture.thumbnail((SIDE, SIDE), Image.Resampling.LANCZOS)
    whole = Image.new("RGB", (SIDE, SIDE), "white")
    whole.paste(picture, ((SIDE - picture.width) // 2, (SIDE - picture.height) // 2))
    return whole


def draw(a, home, raw):
    """Has the other computer draw the raw picture, and returns the seconds it took."""
    command = os.environ.get("LOCAL_SPRITE_COMMAND")
    if not command:
        raise Stop("The local model isn't set up: LOCAL_SPRITE_COMMAND is empty.")
    if (a.folder / "generated/HOLD").exists():
        raise Stop("A file named HOLD in the generated folder stops all new pictures.")
    if not (home / "traits.json").exists():
        raise Stop("This photo has no trait list yet. The hosted model's run reads it, so generate that one first.")
    job = SETTINGS | {"prompt": words(json.loads((home / "traits.json").read_text())), "negative": AVOID,
                      "seed": time.time_ns() % 2**32}
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        (tmp / "job.json").write_text(json.dumps(job))
        square(Image.open(home / "photo.jpg")).save(tmp / "photo.png")
        began = time.monotonic()
        try:
            pc = subprocess.Popen([command, "--job", tmp / "job.json", "--photo", tmp / "photo.png", "--out", tmp / "out.png"],
                                  stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        except OSError as e:
            raise Stop(f"The command in LOCAL_SPRITE_COMMAND can't be run: {e.strerror}.")
        try:
            _, said = pc.communicate(timeout=LONGEST)
        except subprocess.TimeoutExpired:
            pc.terminate()  # not killed, so it can tell the PC to stop and give it back
            pc.communicate()
            raise Stop(f"The PC took longer than {LONGEST} seconds, so this picture was given up.")
        why = said.strip().split("\n")[-1][:300] or "It gave no reason."
        if pc.returncode == OFF:
            raise Stop("The PC doesn't answer. It may be off or asleep.")
        if pc.returncode == BUSY:
            raise Busy(f"The PC can't draw right now. {why}")
        if pc.returncode:
            raise Stop(f"The PC drew no picture. {why}")
        seconds = time.monotonic() - began
        try:
            Image.open(tmp / "out.png").verify()
        except Exception:
            raise Stop("The PC sent back something that isn't a picture.")
        shutil.move(tmp / "out.png", raw)
    return seconds


def make(a):
    home, now = a.folder / "generated" / a.photo, datetime.now()
    stamp = now.strftime("%Y%m%d-%H%M%S-%f")
    try:
        seconds = draw(a, home, home / f"{stamp}-raw.png")
    except Stop as stop:
        return {"error": str(stop), "cost": 0, "busy": isinstance(stop, Busy)}
    return finish(home, {"id": stamp, "mode": "trainer", "model": "local", "mannequin": a.mannequin, "cost": 0, "billed": True,
                         "seconds": round(seconds, 1), "time": now.astimezone().isoformat(), "problem": None})


def self_test():
    refuses_repo(parser(), "--folder")

    def paid(*_):
        raise AssertionError("the local model called the gateway")

    g.post = paid
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        home = folder / "generated/abc"
        home.mkdir(parents=True)
        Image.new("RGB", (30, 40), "grey").save(home / "photo.jpg")
        a = argparse.Namespace(folder=folder, photo="abc", mannequin="2.1")
        cells, solid = trainer_figure(76)
        figure = Image.new("RGB", (96, 96), "white")
        figure.paste(Image.fromarray(cells), (30, 10), Image.fromarray(solid))
        figure.resize((SIDE, SIDE), Image.Resampling.NEAREST).save(folder / "answer.png")
        command = folder / "command"

        def answers(script):
            command.write_text(f"#!/bin/bash\n{script}\n")
            command.chmod(0o755)

        def error(busy=False):
            before = sorted(home.iterdir())
            said = make(a)
            assert said["cost"] == 0 and said["busy"] == busy and sorted(home.iterdir()) == before, said
            return said["error"]

        os.environ.pop("LOCAL_SPRITE_COMMAND", None)
        assert "isn't set up" in error()
        os.environ["LOCAL_SPRITE_COMMAND"] = str(command)
        assert "no trait list" in error()
        traits = dict.fromkeys(TRAITS, "none") | {"hair": "black, short", "top": "red coat", "pink_or_purple_clothing": False}
        write(home / "traits.json", traits)
        assert "can't be run" in error()
        answers("echo working >&2; echo 'Out of memory.' >&2; exit 1")
        assert error() == "The PC drew no picture. Out of memory."
        answers("echo 'ssh: no route' >&2; exit 3")
        assert error() == "The PC doesn't answer. It may be off or asleep."
        answers("echo 'Another job has it.' >&2; exit 4")
        assert error(busy=True) == "The PC can't draw right now. Another job has it."
        answers("while [ $# -gt 0 ]; do [ $1 = --out ] && echo no > $2; shift; done")
        assert "isn't a picture" in error()
        answers("exit 0")
        assert "isn't a picture" in error()
        global LONGEST
        longest, LONGEST = LONGEST, 0.5
        answers(f"trap 'touch {folder}/released; exit 143' TERM; sleep 5 & wait")
        assert "took longer" in error() and (folder / "released").exists()
        LONGEST = longest

        answers(f"""while [ $# -gt 0 ]; do case $1 in
            --job) cp "$2" '{folder}/job.json';; --photo) cp "$2" '{folder}/seen.png';; --out) cp '{folder}/answer.png' "$2";;
        esac; shift; done""")
        said = make(a)
        saved = json.loads((home / f"{said['id']}.json").read_text())
        assert (saved["model"], saved["mode"], saved["cost"], saved["problem"]) == ("local", "trainer", 0, None), saved
        assert (home / f"{said['id']}-raw.png").exists() and Image.open(home / f"{said['id']}-sprite.png").size == (80, 80)
        job = json.loads((folder / "job.json").read_text())
        assert job["prompt"] == "pixel art, 1 person, full body, standing, black, short hair, red coat, simple white background"
        assert Image.open(folder / "seen.png").size == (SIDE, SIDE)
        (folder / "generated/HOLD").touch()
        assert "HOLD" in error()
    print("ok")


def parser():
    p = argparse.ArgumentParser()
    p.add_argument("--folder", type=outside_repo)
    p.add_argument("--photo", help="the name of its folder in generated/")
    p.add_argument("--mannequin")
    p.add_argument("--self-test", action="store_true")
    return p


if __name__ == "__main__":
    args = parser().parse_args()
    if args.self_test:
        self_test()
    elif not (args.folder and args.photo and args.mannequin):
        parser().error("--folder, --photo and --mannequin are required")
    else:
        sys.stdin.buffer.read()  # the photo, which one_sprite.py has saved already
        print(json.dumps(make(args)))
