# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "requests", "numpy", "scipy"]
# ///
"""One trainer sprite from the local open model for the Match tab's test flow (lib/generator.ts runs this):
the photo, its saved trait list and the mannequin -> raw picture -> cleaned sprite. It costs nothing and calls no gateway.

  LOCAL_SPRITE_COMMAND=... uv run one_local.py --folder DIR --photo ID --mannequin 2.1 --way I < PHOTO.jpg
  uv run one_local.py --self-test

The model runs on another computer, behind the command that LOCAL_SPRITE_COMMAND names:

  COMMAND --job job.json --photo photo.png --start start.png --out out.png

It keeps no copy of the photo. It exits 0 with the picture written. Otherwise it says why in one line on stderr, with 3 when the computer doesn't
answer and 4 when it is busy with something else. The page tries again by itself after a 4. DIR and the results are those of
one_sprite.py, which reads the trait list from the photo, so that one runs first.

The picture starts from the grey mannequin given, and a photo adapter on the model looks at the photo. ways.json says how:
at the whole photo or at the person cut out of it (cut_out.swift, macOS only), how strongly, and how much of the
mannequin is drawn over (redraw, 1 for all of it).
A way that is on_key puts the person and the mannequin on the background color asked for, so no white stays between arm and body.
The model draws its own shade of that color, and key_tint.py takes it out. The page's route picks the mannequin: the way's own start, or the match.
"""
import argparse, json, os, shutil, subprocess, sys, tempfile, time
from datetime import datetime
from pathlib import Path

import generate as g
from clean import trainer_figure
from folders import outside_repo, refuses_repo
from key_tint import tint
import one_sprite
from one_sprite import Stop, finish, write
from PIL import Image

SIDE = 768  # the model was trained on sprite pixels of 8 by 8
LONGEST = 300  # seconds a picture may take, loading the model included
STOPPING = 10  # seconds the command then gets to tell the other computer to stop
SETTINGS = {"size": SIDE, "steps": 28, "guidance": 7, "style_strength": 1.0}
WAYS = json.loads((g.HERE / "ways.json").read_text())
OFF, BUSY = 3, 4
AVOID = ("photo, realistic, 3d, blurry, cropped, cut off feet, close-up, portrait, two people, text, watermark, "
         "scenery, ground, shadow, ball")
NO_FLOOR = "shadow under feet, cast shadow, floor, ground line, "  # first, because the model reads the first words best


class Busy(Stop):
    """Worth another try in a while."""


def words(traits, background):
    """The model reads 77 tokens at most, so this is a list and what matters most comes first."""
    ending = {"hair": " hair", "skin_tone": " skin"}
    said = [f"{traits[name]}{ending.get(name, '')}" for name in g.TRAITS if traits[name] and traits[name].lower() != "none"]
    return ", ".join(["pixel art, 1 person, full body, standing", *said, f"{background} background"])


def centred(picture, color):
    """In the middle of a square of this color, whole."""
    whole = Image.new("RGB", (SIDE, SIDE), color)
    whole.paste(picture, ((SIDE - picture.width) // 2, (SIDE - picture.height) // 2), picture)
    return whole


def cut_out(photo, person):
    if shutil.which("swift"):
        subprocess.run(["swift", g.HERE / "cut_out.swift", photo, person], capture_output=True)
    if not person.exists():
        raise Stop("The person couldn't be cut out of the photo. Way E uses the whole photo.")


def seen(way, photo, tmp, color):
    """What the adapter looks at."""
    picture = Image.open(photo).convert("RGBA")
    if way["cut_out"]:
        cut_out(photo, tmp / "person.png")
        picture = Image.open(tmp / "person.png").convert("RGBA")
        picture = picture.crop(picture.getchannel("A").point(lambda alpha: 255 * (alpha > 127)).getbbox())
    picture.thumbnail((SIDE, SIDE), Image.Resampling.LANCZOS)
    return centred(picture, color)


def grey(path, color):
    """The mannequin in the model's sprite pixels."""
    figure = Image.open(path).convert("RGBA")
    return centred(figure.resize((figure.width * 8, figure.height * 8), Image.Resampling.NEAREST), color)


def draw(a, home, raw, seed):
    """Has the other computer draw the raw picture, and returns the seconds it took."""
    command = os.environ.get("LOCAL_SPRITE_COMMAND")
    if not command:
        raise Stop("The local model isn't set up: LOCAL_SPRITE_COMMAND is empty.")
    if (a.folder / "generated/HOLD").exists():
        raise Stop("A file named HOLD in the generated folder stops all new pictures.")
    if not (home / "traits.json").exists():
        raise Stop("This photo has no trait list yet. The hosted model's run reads it, so generate that one first.")
    way = WAYS[a.way]
    traits = json.loads((home / "traits.json").read_text())
    color, background, avoid = "white", "simple white", AVOID
    if way["on_key"]:
        color = g.key_for(traits)
        background, avoid = f"solid bright {'green' if color == g.GREEN else 'magenta'}", NO_FLOOR + AVOID
    job = SETTINGS | {"prompt": words(traits, background), "negative": avoid,
                      "seed": seed, "adapter_strength": way["adapter_strength"], "redraw": way["redraw"]}
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        (tmp / "job.json").write_text(json.dumps(job))
        seen(way, home / "photo.jpg", tmp, color).save(tmp / "photo.png")
        grey(a.folder / one_sprite.MANNEQUINS["trainer"] / f"{a.mannequin}.png", color).save(tmp / "start.png")
        began = time.monotonic()
        try:
            pc = subprocess.Popen([command, "--job", tmp / "job.json", "--photo", tmp / "photo.png",
                                   "--start", tmp / "start.png", "--out", tmp / "out.png"],
                                  stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, encoding="utf-8", errors="replace")
        except OSError as e:
            raise Stop(f"The command in LOCAL_SPRITE_COMMAND can't be run: {e.strerror}.")
        try:
            _, said = pc.communicate(timeout=LONGEST)
        except subprocess.TimeoutExpired:
            pc.terminate()  # not killed, so it can tell the PC to stop and give it back
            try:
                pc.communicate(timeout=STOPPING)
            except subprocess.TimeoutExpired:
                pc.kill()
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
    stamp, seed = now.strftime("%Y%m%d-%H%M%S-%f"), time.time_ns() % 2**32
    try:
        seconds = draw(a, home, home / f"{stamp}-raw.png", seed)
    except Stop as stop:
        return {"error": str(stop), "cost": 0, "busy": isinstance(stop, Busy)}
    return finish(home, {"id": stamp, "mode": "trainer", "model": "local", "mannequin": a.mannequin, "way": a.way, "seed": seed, "cost": 0, "billed": True,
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
        kept = folder / one_sprite.MANNEQUINS["trainer"]
        kept.mkdir(parents=True)
        Image.new("RGBA", (80, 80), "grey").save(kept / "2.1.png")
        a = argparse.Namespace(folder=folder, photo="abc", mannequin="2.1", way="E")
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
        traits = dict.fromkeys(g.TRAITS, "none") | {"hair": "black, short", "top": "red coat", "pink_or_purple_clothing": False}
        write(home / "traits.json", traits)
        assert "can't be run" in error()
        answers("echo working >&2; echo 'Out of memory.' >&2; exit 1")
        assert error() == "The PC drew no picture. Out of memory."
        answers("echo 'ssh: no route' >&2; exit 3")
        assert error() == "The PC doesn't answer. It may be off or asleep."
        answers("echo 'Another job has it.' >&2; exit 4")
        assert error(busy=True) == "The PC can't draw right now. Another job has it."
        answers("printf 'It\\222s in use.' >&2; exit 4")  # not UTF-8
        assert "in use" in error(busy=True)
        answers("while [ $# -gt 0 ]; do [ $1 = --out ] && echo no > $2; shift; done")
        assert "isn't a picture" in error()
        answers("exit 0")
        assert "isn't a picture" in error()
        global LONGEST, STOPPING
        longest, stopping, LONGEST, STOPPING = LONGEST, STOPPING, 0.5, 0.5
        answers(f"trap 'touch {folder}/released; exit 143' TERM; sleep 5 & wait")
        assert "took longer" in error() and (folder / "released").exists()
        answers("trap '' TERM; for i in $(seq 100); do sleep 0.1; done")
        began = time.monotonic()
        assert "took longer" in error() and time.monotonic() - began < 5
        LONGEST, STOPPING = longest, stopping

        answers(f"""while [ $# -gt 0 ]; do case $1 in
            --job) cp "$2" '{folder}/job.json';; --photo) cp "$2" '{folder}/seen.png';; --start) cp "$2" '{folder}/start.png';; --out) cp '{folder}/answer.png' "$2";;
        esac; shift; done""")
        said = make(a)
        saved = json.loads((home / f"{said['id']}.json").read_text())
        assert (saved["model"], saved["mode"], saved["cost"], saved["problem"]) == ("local", "trainer", 0, None), saved
        assert (home / f"{said['id']}-raw.png").exists() and Image.open(home / f"{said['id']}-sprite.png").size == (80, 80)
        job = json.loads((folder / "job.json").read_text())
        assert job["prompt"] == "pixel art, 1 person, full body, standing, black, short hair, red coat, simple white background"
        assert saved["way"] == "E" and (job["adapter_strength"], job["redraw"]) == (0.55, 0.85) and job["seed"] == saved["seed"]
        assert Image.open(folder / "start.png").getpixel((SIDE // 2, SIDE // 2)) == (128, 128, 128)
        assert Image.open(folder / "seen.png").getpixel((SIDE // 2, SIDE // 2)) == (128, 128, 128)

        # The adapter sees the person only, as large as fits. macOS cuts, so here a stand-in does.
        global cut_out
        real, a.way = cut_out, "J"

        def cut_out(photo, person):
            picture = Image.new("RGBA", (30, 40), (0, 0, 0, 0))
            picture.paste("red", (10, 10, 20, 30))
            picture.save(person)

        assert "id" in make(a)
        job = json.loads((folder / "job.json").read_text())
        assert (job["adapter_strength"], job["redraw"]) == (0.8, 0.97)
        look = Image.open(folder / "seen.png")
        assert "simple white background" in job["prompt"] and job["negative"].startswith("photo, realistic")
        assert look.getpixel((SIDE // 2, SIDE // 2))[1:] == (0, 0) and look.getpixel((SIDE // 2 - 8, SIDE // 2)) == (255, 255, 255)

        # The key way has both on the color asked for, green when the clothes are pink or purple, and its raw picture loses that color.
        a.way = "K"
        for pink, name, color, drawn, cloth in ((False, "magenta", (255, 0, 255), (243, 80, 188), (150, 85, 150)),
                                                (True, "green", (0, 255, 0), (10, 226, 4), (90, 150, 90))):
            write(home / "traits.json", traits | {"pink_or_purple_clothing": pink})
            answer = Image.new("RGB", (96, 96), drawn)
            answer.paste(Image.fromarray(cells), (30, 10), Image.fromarray(solid))
            answer.paste(cloth, (38, 65, 50, 77))  # clean.py alone takes this for background
            answer.resize((SIDE, SIDE), Image.Resampling.NEAREST).save(folder / "answer.png")
            said = make(a)
            assert json.loads((home / f"{said['id']}.json").read_text())["problem"] is None
            job = json.loads((folder / "job.json").read_text())
            assert job["prompt"].endswith(f"red coat, solid bright {name} background") and job["negative"].startswith("shadow under feet")
            assert (job["adapter_strength"], job["redraw"]) == (0.8, 0.94)
            for file in ("seen.png", "start.png"):
                assert Image.open(folder / file).getpixel((0, 0)) == color, (file, name)
            assert Image.open(home / f"{said['id']}-raw.png").getpixel((0, 0)) == drawn
            sprite = Image.open(home / f"{said['id']}-sprite.png").convert("RGBA")
            assert sum(p[3] > 0 for p in sprite.get_flattened_data()) >= solid.sum(), (name, "a hole in the figure")
            assert sprite.getpixel((0, 0))[3] == 0 and tint([p[:3] for p in sprite.get_flattened_data() if p[3]], pink).max() <= 15

        def cut_out(photo, person):
            real(folder / "missing.jpg", person)

        assert "couldn't be cut out" in error()
        (folder / "generated/HOLD").touch()
        assert "HOLD" in error()
    print("ok")


def parser():
    p = argparse.ArgumentParser()
    p.add_argument("--folder", type=outside_repo)
    p.add_argument("--photo", help="the name of its folder in generated/")
    p.add_argument("--mannequin")
    p.add_argument("--way", choices=list(WAYS))
    p.add_argument("--self-test", action="store_true")
    return p


if __name__ == "__main__":
    args = parser().parse_args()
    if args.self_test:
        self_test()
    elif not (args.folder and args.photo and args.mannequin and args.way):
        parser().error("--folder, --photo, --mannequin and --way are required")
    else:
        sys.stdin.buffer.read()  # the photo, which one_sprite.py has saved already
        print(json.dumps(make(args)))
