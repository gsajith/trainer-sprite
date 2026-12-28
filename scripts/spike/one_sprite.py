# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==13.0.0", "requests==2.34.2", "numpy==2.5.5", "scipy==1.18.1"]
# ///
"""One sprite for the Match tab's test flow (lib/generator.ts runs this): photo and mannequin -> raw
picture -> cleaned sprite, with the locked prompt, inputs and cleanup of generate.py and clean.py.

  AI_GATEWAY_TOKEN=... uv run one_sprite.py --folder DIR --photo ID --type trainer --model MODEL --mannequin 2.1
      [--fake-picture FILE] < PHOTO.jpg
      --fake-picture answers with this picture and a made-up cost, and calls nothing
  uv run one_sprite.py --self-test

DIR holds examples/, style/ and generated/. The photo is saved as generated/ID/photo.jpg, and the result
lands beside it: TIME-raw.png, TIME-sprite.png and TIME.json. The last line printed is JSON: the result's id,
or the error and what it cost. A call billed more than was held for it is an error too, and exits 1. The picture is
saved all the same.

Each day has a call log of its own in generated/calls/, so generate.py's spend limit counts per day.
To raise or lower the limit for one day, write the dollars in that day's folder: generated/calls/2026-01-31/limit.json.
To stop it from outside, put a file named HOLD in generated/. One run at a time.
"""
import argparse, base64, contextlib, fcntl, io, json, re, shutil, sys, tempfile, time
from datetime import datetime
from pathlib import Path

import generate as g
from clean import clean
from folders import outside_repo, refuses_repo
from key_tint import ready
from PIL import Image

MANNEQUINS = {"trainer": "style/mannequins-all/kept", "overworld": "style/mannequins-v2"}
HIGHEST_LIMIT = 10  # dollars a limit.json can allow


class Stop(Exception):
    """Ends the run with a message for the page."""


def write(path, value):
    """All of it or nothing: the page may be reading."""
    part = path.with_suffix(".part")
    part.write_text(json.dumps(value))
    part.replace(path)


def check_hold(a):
    if (a.folder / "generated/HOLD").exists():
        raise Stop("A file named HOLD in the generated folder stops all new pictures.")


def limit_for(day):
    """The most to spend that day. A file that can't be read as an amount stops the run, never the limit."""
    path = day / "limit.json"
    if not path.exists():
        return g.STOP_USD
    try:
        said = path.read_text(encoding="utf-8").strip()
    except (OSError, UnicodeDecodeError):
        said = ""
    if not re.fullmatch(r"\d{1,3}(\.\d{1,2})?", said, re.ASCII) or float(said) > HIGHEST_LIMIT:
        raise Stop(f"limit.json in today's call folder must hold dollars from 0 to {HIGHEST_LIMIT}, like 4 or 2.50.")
    return float(said)


def draw(a, day):
    """The logged call of the picture."""
    check_hold(a)
    home = a.folder / "generated" / a.photo
    photo = g.shrink(home / "photo.jpg")
    listed = day / f"traits-{a.photo}.json"
    if (home / "traits.json").exists():
        shutil.copy(home / "traits.json", listed)
    try:
        traits = g.traits_for(a.photo, photo)
    except (KeyError, TypeError, ValueError, IndexError):
        raise Stop(f"The trait list failed: {g.calls[-1]['error'] or 'no list in the reply'}")
    sheet = g.pair_sheet(a.folder / "examples/pairs" / a.type, a.type, g.SCALE[a.type, a.model])
    grey = g.mannequin(Image.open(a.folder / MANNEQUINS[a.type] / f"{a.mannequin}.png"), a.type)
    try:
        prompt, pictures = g.inputs(a.type, a.model, photo, traits, sheet, grey)
    except KeyError as missing:
        # Not kept, or every later run of this photo would fail on it too.
        listed.unlink()
        (home / "traits.json").unlink(missing_ok=True)
        raise Stop(f"The trait list came back without {missing}. The next try asks for a new one.")
    shutil.copy(listed, home / "traits.json")

    before = [c for c in g.calls if c["model"] == a.model]
    if not g.billed(a.model) and sum(g.counted(c) > 0 for c in before) >= g.UNPRICED:
        raise Stop(f"{a.model} reported no price for {g.UNPRICED} calls today, so it is stopped until tomorrow.")
    tries = [c["try"] for c in before if (c["photo"], c["type"]) == (a.photo, a.type)]
    count = len(g.calls)
    check_hold(a)  # again, because the trait list took a while
    g.run_job((a.model, a.photo, a.type, pictures, prompt, max(tries, default=0) + 1))
    if len(g.calls) == count:
        raise Stop(f"Today's spend limit of ${g.STOP_USD:.2f} is reached.")
    return g.calls[-1]


def finish(home, result):
    """Cleans a saved raw picture and completes its details."""
    stamp = result["id"]
    raw = home / f"{stamp}-raw.png"
    try:
        with tempfile.TemporaryDirectory() as tmp:
            _, checks = clean(ready(raw, result, Path(tmp)), result["mode"], Path(tmp))
            shutil.move(Path(tmp) / raw.name, home / f"{stamp}-sprite.png")
        result["edges"] = checks["edges"]
        result["problem"] = None if checks["right_height"] and checks["right_ratio"] else (
            f"The figure is {checks['figure'][1]} rows tall, {checks['ratio_error']:+.1%} off the drawn proportions. "
            "That is outside the cleanup's limits.")
    except Exception as e:  # any picture the model returns, however odd
        result["problem"] = f"The cleanup failed: {type(e).__name__}."
    write(home / f"{stamp}.json", result)
    return {"id": stamp}


def make(a):
    generated = a.folder / "generated"
    home, now = generated / a.photo, datetime.now()
    day = generated / "calls" / now.date().isoformat()
    (day / "raw").mkdir(parents=True, exist_ok=True)
    with (generated / "calls" / "running").open("w") as running:
        try:
            fcntl.flock(running, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return {"error": "Another sprite is being made. Wait for it to finish.", "cost": 0}
        g.args = argparse.Namespace(out=day)
        g.over.clear()
        g.calls[:] = g.read_log("calls.jsonl")
        finished = {c["id"] for c in g.calls}
        g.calls.extend(c | {"status": 0, "cost_usd": None} for c in g.read_log("started.jsonl") if c["id"] not in finished)
        before = g.spent()
        try:
            g.STOP_USD = limit_for(day)
        except Stop as stop:
            return {"error": str(stop), "cost": 0}
        # The page counts the most this run could cost until it ends in a known way, not when it is
        # killed, interrupted or crashes.
        write(day / "spent.json", before + g.MOST_PER_TRAITS_CALL + g.most_for(a.model))
        try:
            call = draw(a, day)
            if call["status"] != 200:
                raise Stop(f"The model answered {call['status']}: {call['error']}")
        except (Stop, SystemExit) as stop:
            write(day / "spent.json", g.spent())
            # A call can fail and be billed over its hold too. The stop that follows such a bill says so itself.
            why = str(stop) if not g.over or g.over[0] in str(stop) else f"{g.over[0]}. {stop}"
            return {"error": why, "cost": g.spent() - before}
        write(day / "spent.json", g.spent())

        cost, stamp = g.spent() - before, now.strftime("%Y%m%d-%H%M%S-%f")
        raw = home / f"{stamp}-raw.png"
        shutil.move(day / "raw" / f"{a.photo}_{a.model.split('/')[1]}_{a.type}_{call['try']}.png", raw)
        result = {"id": stamp, "mode": a.type, "model": a.model, "mannequin": a.mannequin, "cost": cost,
                  "billed": bool(call["cost_usd"]), "seconds": call["seconds"], "time": now.astimezone().isoformat(),
                  "prompt": call["prompt"], "problem": "The cleanup didn't finish."}
        write(home / f"{stamp}.json", result)  # the picture is paid for, so it is kept whatever comes next
        if call["cost_usd"]:
            prices = generated / "calls" / "prices.json"
            known = json.loads(prices.read_text()) if prices.exists() else {}
            write(prices, known | {f"{a.type} {a.model}": cost})
        done = finish(home, result)
        return {"error": f"{g.over[0]}. The picture is saved, and Generate sprite shows it for free.", "cost": cost} if g.over else done


def answer(a):
    """Prints how the run ended for the page. Returns the exit code."""
    print(json.dumps(make(a)), flush=True)
    return 1 if g.over else 0


def fake(picture, cost="0.0741", traits_cost="0.0006"):
    """Stands in for the gateway."""
    names = re.findall(r"^- (\w+):", (g.HERE / f"prompts/traits.{g.TRAITS_VERSION}.txt").read_text(), re.M)
    traits = dict.fromkeys(names, "none") | {"pink_or_purple_clothing": False}
    data = base64.b64encode(picture).decode()

    def post(path, body):
        if path == "/chat/completions":
            return 200, {"gateway": {"cost": traits_cost}, "choices": [{"message": {"content": json.dumps(traits)}, "finish_reason": "stop"}]}, 0.1
        return 200, {"gateway": {"cost": cost}, "data": [{"b64_json": data}]}, 1.0

    return post


def self_test():
    from clean import trainer_figure
    refuses_repo(p, "--folder")
    # A figure in 12 pixel blocks on the key color, as the prompt asks for.
    cells, solid = trainer_figure(76)
    size = (solid.shape[1] * 12, solid.shape[0] * 12)
    drawn = Image.new("RGB", (1024, 1024), g.MAGENTA)
    drawn.paste(Image.fromarray(cells).resize(size, 0), ((1024 - size[0]) // 2, 60), Image.fromarray(solid).resize(size, 0))
    buf = io.BytesIO()
    drawn.save(buf, "PNG")

    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        home, calls = folder / "generated/abc", folder / "generated/calls"
        day = calls / datetime.now().date().isoformat()
        for at in ("examples/pairs/trainer", MANNEQUINS["trainer"], "generated/abc"):
            (folder / at).mkdir(parents=True)
        Image.new("RGB", (60, 90)).save(home / "photo.jpg")
        Image.new("RGBA", (80, 80), (90, 90, 90, 255)).save(folder / MANNEQUINS["trainer"] / "2.1.png")
        for n in range(1, 7):
            Image.new("RGB", (64, 96)).save(folder / f"examples/pairs/trainer/pair-0{n}-x-photo.jpg")
            Image.new("RGBA", (80, 80)).save(folder / f"examples/pairs/trainer/pair-0{n}-x-sprite.png")
        model = "openai/gpt-image-2.6-sunburst"
        a = p.parse_args(["--folder", tmp, "--photo", "abc", "--type", "trainer", "--model", model, "--mannequin", "2.1"])
        sent = []

        def gateway(post):
            def counted(path, body):
                sent.append((path, body))
                return post(path, body)
            g.post = counted

        gateway(fake(buf.getvalue()))
        said = make(a)
        result = json.loads((home / f"{said['id']}.json").read_text())
        assert result["problem"] is None and result["edges"] == [], result
        assert abs(result["cost"] - 0.0747) < 1e-9 and result["mannequin"] == "2.1" and result["billed"]
        assert Image.open(home / f"{said['id']}-sprite.png").size == (80, 80)
        assert Image.open(home / f"{said['id']}-raw.png").size == (1024, 1024)
        assert json.loads((calls / "prices.json").read_text()) == {f"trainer {model}": result["cost"]}
        grey = Image.open(io.BytesIO(base64.b64decode(sent[1][1]["images"][2]["image_url"].split(",")[1])))
        assert grey.getpixel((512, 512)) == (90, 90, 90), "the chosen mannequin wasn't sent"

        # Again: a second result beside the first, and the trait list isn't paid for twice.
        again = make(a)
        assert [path for path, _ in sent].count("/chat/completions") == 1 and len(sent) == 3
        assert again["id"] != said["id"] and (home / f"{said['id']}-raw.png").exists()
        assert abs(json.loads((day / "spent.json").read_text()) - 0.1488) < 1e-9

        # The shoes run off the bottom: the sprite is within the limits, and the page is told all the same.
        low, buffer = Image.new("RGB", (1024, 1024), g.MAGENTA), io.BytesIO()
        low.paste(drawn, (0, 1024 - 60 - size[1] + 30))
        low.save(buffer, "PNG")
        gateway(fake(buffer.getvalue()))
        cut = json.loads((home / f"{make(a)['id']}.json").read_text())
        assert cut["edges"] == ["bottom"] and cut["problem"] is None, cut

        # A picture the cleanup can't read is still kept, with its cost.
        blank = io.BytesIO()
        Image.new("RGB", (64, 64), g.MAGENTA).save(blank, "PNG")
        gateway(fake(blank.getvalue()))
        odd = make(a)
        kept = json.loads((home / f"{odd['id']}.json").read_text())
        assert "cleanup failed" in kept["problem"] and (home / f"{odd['id']}-raw.png").exists()

        # A refusal costs nothing, and a timeout counts as the most the call could cost. Neither is tried again.
        sent.clear()
        gateway(lambda path, body: (400, {"error": "refused"}, 1))
        said = make(a)
        assert "400" in said["error"] and "refused" in said["error"] and said["cost"] == 0
        gateway(lambda path, body: (0, {"error": "ReadTimeout"}, 400))
        assert abs(make(a)["cost"] - g.most_for(model)) < 1e-9
        assert len(sent) == 2

        # Nothing is sent past the day's limit, with a HOLD file, or while another run is going.
        sent.clear()
        limit, g.STOP_USD = g.STOP_USD, g.spent() + 0.01
        assert "limit" in make(a)["error"] and not sent
        g.STOP_USD = limit
        # That day's own limit counts instead, until the file is gone.
        (day / "limit.json").write_text(f"{g.spent():.2f}")
        assert "limit" in make(a)["error"] and not sent
        for odd in ("nan", "inf", "-1", "1_0", "1e1", "$5", "", "11"):
            (day / "limit.json").write_text(odd)
            assert "limit.json" in make(a)["error"] and not sent, odd
        (day / "limit.json").write_text("4", encoding="utf-16")
        assert "limit.json" in make(a)["error"] and not sent
        (day / "limit.json").write_text(f"{g.spent() + 1:.2f}\n")
        gateway(fake(buf.getvalue()))
        assert "id" in make(a) and len(sent) == 1
        (day / "limit.json").unlink()
        g.STOP_USD = limit
        sent.clear()
        (folder / "generated/HOLD").touch()
        assert "HOLD" in make(a)["error"]
        (folder / "generated/HOLD").unlink()

        # A trait list with a key missing is asked for again, not kept.
        def forget():
            (home / "traits.json").unlink(missing_ok=True)
            (day / "traits-abc.json").unlink(missing_ok=True)

        forget()
        listing = {"gateway": {"cost": "0.0006"}, "choices": [{"message": {"content": '{"hair": "red"}'}, "finish_reason": "stop"}]}
        gateway(lambda path, body: (200, listing, 0.1))
        assert "came back without" in make(a)["error"]
        gateway(fake(buf.getvalue()))
        assert "id" in make(a)
        assert [path for path, _ in sent] == ["/chat/completions", "/chat/completions", "/images/edits"]
        sent.clear()

        # A HOLD that comes during the trait list still stops the picture.
        forget()
        drawing = fake(buf.getvalue())
        gateway(lambda path, body: ((folder / "generated/HOLD").touch(), drawing(path, body))[1])
        assert "HOLD" in make(a)["error"] and [path for path, _ in sent] == ["/chat/completions"]
        (folder / "generated/HOLD").unlink()
        sent.clear()
        with (calls / "running").open("w") as running:
            fcntl.flock(running, fcntl.LOCK_EX)
            assert "Another" in make(a)["error"]
        assert not sent

        # A bill over the hold: the page hears it, no other call follows, and a picture that was drawn is kept.
        # Also when the call failed: a trait list or a picture that can't be read. Each bill is over the one before, which is held by then.
        no_list = lambda path, body: (200, listing | {"gateway": {"cost": "0.0062"}, "choices": []}, 0.1)
        for post, paid, kept, also in ((fake(buf.getvalue(), traits_cost="0.0061"), 1, 0, "No more calls"), (fake(buf.getvalue(), "0.1001"), 2, 1, "is saved"),
                                       (no_list, 1, 0, "The trait list failed"), (fake(b"no picture", "0.1002"), 2, 0, "The model answered no-image")):
            forget()
            sent.clear()
            raws = len(list(home.glob("*-raw.png")))
            gateway(post)
            with contextlib.redirect_stdout(io.StringIO()) as printed:
                code = answer(a)
            said = json.loads(printed.getvalue().splitlines()[-1])
            assert said["error"].count("OVER THE HOLD") == 1 and also in said["error"] and code == 1 and len(sent) == paid, (said, code, len(sent))
            assert len(list(home.glob("*-raw.png"))) == raws + kept, "a paid picture wasn't kept"
        forget()
        gateway(fake(buf.getvalue()))
        assert answer(a) == 0, "a run stopped for the bill of an earlier one"
        sent.clear()

        # Interrupted while the picture is drawn: the page counts the most it could have cost.
        def interrupt(path, body):
            raise KeyboardInterrupt

        gateway(interrupt)
        try:
            make(a)
        except KeyboardInterrupt:
            pass
        most = g.spent() + g.MOST_PER_TRAITS_CALL + g.most_for(model)
        assert len(sent) == 1 and abs(json.loads((day / "spent.json").read_text()) - most) < 1e-9
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--folder", type=outside_repo)
    p.add_argument("--photo", help="the name of its folder in generated/")
    p.add_argument("--type", choices=list(MANNEQUINS))
    p.add_argument("--model", choices=list(g.IMAGE_MODELS))
    p.add_argument("--mannequin")
    p.add_argument("--fake-picture", type=Path)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    elif not (args.folder and args.photo and args.type and args.model and args.mannequin):
        p.error("--folder, --photo, --type, --model and --mannequin are required")
    else:
        if args.fake_picture:
            g.post = fake(args.fake_picture.read_bytes())
        # Saved here and not by the caller, so that --folder is known to be outside the repo.
        home = args.folder / "generated" / args.photo
        home.mkdir(parents=True, exist_ok=True)
        (home / "photo.part").write_bytes(sys.stdin.buffer.read())
        (home / "photo.part").replace(home / "photo.jpg")
        sys.exit(answer(args))
