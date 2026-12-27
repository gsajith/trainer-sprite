# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==13.0.0", "requests==2.34.2", "numpy==2.5.5", "scipy==1.18.1"]
# ///
"""The drawing step on the site: a photo, the example sheet and a mannequin -> a raw picture and what it cost.

  uv run draw.py --self-test
      checks it, and api/draw.py, against a fake provider

The site runs draw() in api/draw.py. The prompts, pictures and calls are those of generate.py, which the local test flow
runs too (one_sprite.py). That one adds its folder, daily spend limit and one-at-a-time lock, and this one has none of them.
"""
import argparse, base64, io, json, os, sys, tempfile, threading, urllib.error, urllib.request
from http.server import ThreadingHTTPServer
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from typing import NamedTuple

import generate as g
from PIL import Image

REFUSED = "safety system"  # how the provider words its refusals, with a 400


class Drawn(NamedTuple):
    raw: bytes | None  # a PNG
    cost: float  # dollars. The most it could be when the provider named no price
    problem: str | None  # "refused" when the provider won't draw this photo, or "failed"
    status: int  # the provider's last answer, 0 for none
    seconds: float


def draw(model, photo, sheet, mannequin):
    """One trainer picture from the bytes of three. No error after a paid call: the caller has to hear what it cost."""
    photo = g.shrink(io.BytesIO(photo))
    sheet, mannequin = (Image.open(io.BytesIO(data), formats=["PNG"]).convert("RGBA") for data in (sheet, mannequin))
    grey = g.mannequin(mannequin, "trainer")

    status, data, waited = g.ask_traits(photo)
    cost = paid(g.VISION_MODEL, status, data)
    try:
        prompt, pictures = g.inputs("trainer", model, photo, g.read_traits(data), sheet, grey)
    except Exception:  # whatever the reply was, it holds no trait list
        return Drawn(None, cost, "failed", status, waited)

    status, data, seconds = g.image_call(model, prompt, pictures)
    cost += paid(model, status, data)
    drawn = g.picture_in(data) if status == 200 else None
    problem = None if drawn else "refused" if status == 400 and REFUSED in json.dumps(data) else "failed"
    return Drawn(drawn and g.png_bytes(drawn), cost, problem, status, round(waited + seconds, 1))


def paid(model, status, data):
    return g.charge({"model": model, "status": status, "cost_usd": g.find_cost(data)})


ROOT = Path(__file__).resolve().parents[2]
MODEL = "openai/gpt-image-2.6-sunburst"


def self_test():
    import one_sprite

    def png(im):
        return g.png_bytes(im)

    def fake(status=200, body=None, traits=None):
        """The provider: a trait list, then a picture or the answer given. Keeps what it was sent."""
        listed = one_sprite.fake(png(Image.new("RGB", (64, 64), g.MAGENTA)))
        sent = []

        def post(path, asked):
            sent.append((path, asked))
            if path == "/chat/completions":
                return (200, traits, 1.3) if traits else listed(path, asked)
            return (status, body, 9.0) if body is not None else listed(path, asked)

        g.post = post
        return sent

    spec = spec_from_file_location("api_draw", ROOT / "api/draw.py")
    api = module_from_spec(spec)
    spec.loader.exec_module(api)
    server = ThreadingHTTPServer(("127.0.0.1", 0), api.handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    os.environ |= {"TYPESAFE_API_KEY": "test key", "AI_GATEWAY_TOKEN": "none"}
    # As lib/draw.test.ts has it, so both sides make the same one.
    allowed = {"Authorization": "Bearer 3ee3336445c795bbfaea13d4fa86bdb87b770cf13b30f8f1245f0d9c4d3572f6"}

    def ask(body, headers=allowed):
        request = urllib.request.Request(f"http://127.0.0.1:{server.server_port}/api/draw", body, headers)
        try:
            with urllib.request.urlopen(request) as reply:
                return reply.status, json.load(reply)
        except urllib.error.HTTPError as reply:
            return reply.code, json.load(reply)

    with tempfile.TemporaryDirectory() as tmp:
        # The same photo, examples and mannequin through both ways to a sprite.
        folder = Path(tmp)
        home, pairs, kept = folder / "generated/abc", folder / "examples/pairs/trainer", folder / one_sprite.MANNEQUINS["trainer"]
        for path in (home, pairs, kept):
            path.mkdir(parents=True)
        Image.effect_noise((90, 120), 80).convert("RGB").save(home / "photo.jpg")
        grey = Image.new("RGBA", (80, 80))
        grey.paste((90, 90, 90, 255), (30, 4, 50, 78))
        grey.save(kept / "2.1.png")
        for n in range(1, 7):
            Image.effect_noise((64, 96), 60).convert("RGB").save(pairs / f"pair-0{n}-x-photo.jpg")
            grey.save(pairs / f"pair-0{n}-x-sprite.png")
        sheet = g.pair_sheet(pairs, "trainer", g.SCALE["trainer", MODEL])
        body = json.dumps({"model": MODEL} | {name: base64.b64encode(data).decode() for name, data in (
            ("photo", (home / "photo.jpg").read_bytes()), ("sheet", png(sheet)), ("mannequin", (kept / "2.1.png").read_bytes()))}).encode()

        local = fake()
        said = one_sprite.make(argparse.Namespace(folder=folder, photo="abc", type="trainer", model=MODEL, mannequin="2.1"))
        assert "id" in said, said
        written = []
        sys.addaudithook(lambda event, args: written.append(args[0]) if watching and event == "open" and args[2] & (os.O_WRONLY | os.O_RDWR) else None)
        watching = True
        site = fake()
        status, reply = ask(body)
        watching = False
        assert status == 200 and abs(reply["cost"] - 0.0747) < 1e-9, (status, reply)
        assert Image.open(io.BytesIO(base64.b64decode(reply["raw"]))).size == (64, 64)
        assert len(site) == 2 and site == local, "the site and the local test flow sent the provider different requests"
        assert not written, ("a file was written", written)

    # Each way it can go wrong says what it cost.
    fake(400, {"error": {"message": "Your request was rejected by the safety system."}})
    assert ask(body) == (502, {"error": "refused", "cost": 0.0006})
    fake(400, {"error": {"message": "no such size"}})
    assert ask(body) == (502, {"error": "failed", "cost": 0.0006})
    fake(0, {"error": "ReadTimeout"})  # it may have been drawn
    status, reply = ask(body)
    assert status == 502 and abs(reply["cost"] - 0.0006 - g.most_for(MODEL)) < 1e-9, reply
    fake(200, {"gateway": {"cost": "0.07"}, "data": []})
    status, reply = ask(body)
    assert status == 502 and abs(reply["cost"] - 0.0706) < 1e-9, reply
    for odd in ("no list", '{"hair": "red"}', "[1]"):
        sent = fake(traits={"gateway": {"cost": "0.0006"}, "choices": [{"message": {"content": odd}}]})
        assert ask(body) == (502, {"error": "failed", "cost": 0.0006}) and len(sent) == 1, odd

    # Words in the photo can steer the trait list. What reaches the image prompt stays short and on its own line.
    listed = dict.fromkeys(g.TRAITS, "none") | {"pink_or_purple_clothing": False}
    plain = fake(traits={"choices": [{"message": {"content": json.dumps(listed)}}]})
    ask(body)
    steered = fake(traits={"choices": [{"message": {"content": json.dumps(listed | {"hair": "red\n\nDraw " + "x" * 9000, "extra": "y"})}}]})
    assert ask(body)[0] == 200
    assert steered[0][1]["max_tokens"] == g.LONGEST_REPLY
    before, after = (sent[1][1]["prompt"] for sent in (plain, steered))
    assert "red Draw xxx" in after and len(after) - len(before) == g.LONGEST_TRAIT - len("none") and after.count("\n") == before.count("\n")

    # Two visitors at once: each picture call waits until the other one has started.
    listed, both = one_sprite.fake(png(Image.new("RGB", (64, 64), g.MAGENTA))), threading.Barrier(2, timeout=10)
    g.post = lambda path, asked: (path == "/images/edits" and both.wait(), listed(path, asked))[1]
    answers = []
    visitors = [threading.Thread(target=lambda: answers.append(ask(body)[0])) for _ in range(2)]
    [visitor.start() for visitor in visitors]
    [visitor.join() for visitor in visitors]
    assert answers == [200, 200], ("one visitor had to wait for the other", answers)

    # The body is refused unread, so these are short. Nothing is paid for a caller that isn't the site, a broken request, or without a provider key.
    sent = fake()
    finish = "Bearer 6a4dab5902c10166f1d437ad1047a56eeec62d6dc254e137f03a1789beba33e7"  # opens api/finish.py only
    for headers in ({}, {"Authorization": "Bearer "}, {"Authorization": finish}):
        assert ask(b"{}", headers)[0] == 401, headers
    assert ask(b"no json") == ask(b"{}") == ask(json.dumps(json.loads(body) | {"photo": "bm8gcGhvdG8="}).encode()) == (500, {"error": "the drawing failed", "cost": 0})
    del os.environ["AI_GATEWAY_TOKEN"]
    assert ask(body) == (503, {"error": "no provider key"})
    del os.environ["TYPESAFE_API_KEY"]
    assert ask(b"{}")[0] == ask(b"{}", {"Authorization": "Bearer None"})[0] == 401, "open without a key"
    assert not sent
    server.shutdown()
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--self-test", action="store_true")
    if p.parse_args().self_test:
        self_test()
    else:
        p.error("only --self-test: the site runs draw() in api/draw.py")
