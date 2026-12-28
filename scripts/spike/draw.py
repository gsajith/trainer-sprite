# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==13.0.0", "requests==2.34.2", "numpy==2.5.5", "scipy==1.18.1"]
# ///
"""The drawing step on the site: a photo, the example sheet and a mannequin -> a raw picture and what it cost.
For a photo of two to four people the mannequin is the grey adult, and all of them are in the one picture (group.py).

  uv run draw.py --self-test
      checks it, and api/draw.py, against a fake provider

The site runs draw() in api/draw.py. For one person the prompts, pictures and calls are those of generate.py, which
the local test flow runs too (one_sprite.py). That one adds its folder, daily spend limit and one-at-a-time lock, and
this one has none of them.
"""
import argparse, base64, contextlib, hashlib, io, json, os, re, sys, tempfile, threading, urllib.error, urllib.request
from http.server import ThreadingHTTPServer
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from typing import NamedTuple

import generate as g
import group
from PIL import Image

REFUSED = "safety system"  # how the provider words its refusals, with a 400


class Drawn(NamedTuple):
    raw: bytes | None  # a PNG
    cost: float  # dollars. The most it could be when the provider named no price
    problem: str | None  # "refused" when the provider won't draw this photo, or "failed"
    status: int  # the provider's last answer, 0 for none
    seconds: float


def draw(model, photo, sheet, mannequin, people=1):
    """One picture of everybody from the bytes of three. No error after a paid call: the caller has to hear what it cost."""
    if type(people) is not int or not 1 <= people <= group.MOST:
        raise ValueError("not one to four people")
    photo = g.shrink(io.BytesIO(photo))
    sheet, mannequin = (Image.open(io.BytesIO(data), formats=["PNG"]).convert("RGBA") for data in (sheet, mannequin))
    grey = g.mannequin(mannequin, "trainer") if people == 1 else group.adult(mannequin)

    status, data, waited = g.ask_traits(photo) if people == 1 else group.ask_traits(photo, people)
    cost = paid(g.VISION_MODEL, status, data)
    try:
        if people == 1:
            (prompt, pictures), size = g.inputs("trainer", model, photo, g.read_traits(data), sheet, grey), g.SIZE
        else:
            prompt, pictures, size = group.inputs(photo, group.read_traits(data, people), sheet, grey)
    except Exception:  # whatever the reply was, it holds no trait list of this many people
        return Drawn(None, cost, "failed", status, waited)

    status, data, seconds = g.image_call(model, prompt, pictures, size)
    cost += paid(model, status, data)
    drawn = g.picture_in(data) if status == 200 else None
    problem = None if drawn else "refused" if status == 400 and REFUSED in json.dumps(data) else "failed"
    return Drawn(drawn and g.png_bytes(drawn), cost, problem, status, round(waited + seconds, 1))


def paid(model, status, data):
    return g.charge({"model": model, "status": status, "cost_usd": g.find_cost(data)})


ROOT = Path(__file__).resolve().parents[2]
MODEL = "openai/gpt-image-2.6-sunburst"
ONE_PERSON = "30479ea6c43453bc81e8c7752fdf9078ce3c0e4516914f918ac7170ca32f11bc"


@contextlib.contextmanager
def leaves_nothing(*words):
    """Fails when a file is written meanwhile, or when one of the words is printed."""
    written, watching, said = [], True, io.StringIO()
    # A hook can't be taken away again, so it looks at the flag.
    sys.addaudithook(lambda event, args: written.append(args[0]) if watching and event == "open" and args[2] & (os.O_WRONLY | os.O_RDWR) else None)
    with contextlib.redirect_stdout(said), contextlib.redirect_stderr(said):
        yield
    watching = False
    assert not written, ("a file was written", written)
    assert not [word for word in words if word in said.getvalue()], "something of the photo was printed"


def unseen(ask, body, *words):
    """The site's answer to a drawing that goes wrong, which leaves nothing behind either."""
    with leaves_nothing(*words):
        return ask(body)


def group_test(ask, fake, body):
    """Photos of two to four people: what the provider is asked, and what each failure costs."""
    grey = Image.new("RGBA", (80, 80))
    grey.paste((90, 90, 90, 255), (30, 2, 50, 78))  # 76 blocks tall
    body = body | {"mannequin": base64.b64encode(g.png_bytes(grey)).decode()}

    photo, sheet = (io.BytesIO(base64.b64decode(body[name])) for name in ("photo", "sheet"))
    photo, sheet = g.shrink(photo), Image.open(sheet).convert("RGBA")

    def person(n, age="adult", standing=True, on_shoulders=False):
        return {name: f"{name} {n}" for name in group.TRAITS} | {"age": age, "standing": standing, "on_shoulders": on_shoulders}

    def answered(people, pink=False, **more):
        said = {"arrangement": "They hug.", "people": people, "pink_or_purple_clothing": pink} | more
        return {"gateway": {"cost": "0.0013"}, "choices": [{"message": {"content": json.dumps(said)}}]}

    def drawn(people, pink=False, **more):
        """The two requests for these people, the second one checked against the first."""
        sent = fake(traits=answered(people, pink, **more))
        with leaves_nothing("They hug", *(one["hair"] for one in people), "Person 1"):
            status, reply = ask(json.dumps(body | {"people": len(people)}).encode())
        assert status == 200 and abs(reply["cost"] - 0.0754) < 1e-9, (status, reply)
        [(_, asked), (path, image)] = sent
        assert path == "/images/edits" and asked["max_tokens"] == group.LONGEST_REPLY
        words, seen = asked["messages"][0]["content"]
        assert f"the {len(people)} people" in words["text"]
        key = g.GREEN if pink else g.MAGENTA
        assert [seen["image_url"]["url"], *(one["image_url"] for one in image["images"][:2])] == [photo, photo, g.on_key(sheet, key)]
        assert len(image["images"]) == 3
        return image

    def adult_in(image):
        """The corners and the color of the grey figure in the third picture, and the picture's size."""
        picture = Image.open(io.BytesIO(base64.b64decode(image["images"][2]["image_url"].split(",")[1])))
        alone = picture.point(lambda v: 255 if v == 90 else 0).convert("L").point(lambda v: 255 if v == 255 else 0)
        assert alone.histogram()[255] == 20 * 76 * 12 * 12, "not one grey adult"
        return alone.getbbox(), picture.getpixel((0, 0)), "%dx%d" % picture.size

    child, up = person(2, "child"), person(3, "child", standing=False, on_shoulders=True)
    held, low = person(4, "child", standing=False), person(5, standing=False)
    for people, who, size, canvas in (
        ([person(1), child], "1 adult and 1 child", "1024x1024", "80 pixels wide and 80 "),
        ([person(1), child, held, child], "1 adult and 3 children", "1024x1024", "80 pixels wide and 80 "),
        ([person(1), person(2)], "2 adults", "1536x1024", "128 pixels wide and 80 "),
        ([person(1), person(2), person(3)], "3 adults", "1536x1024", "128 pixels wide and 80 "),
        ([person(1), person(2), held, child], "2 adults and 2 children", "1536x1024", "128 pixels wide and 80 "),
        ([child, child], "2 children", "1536x1024", "128 pixels wide and 80 "),
        ([person(1), up], "1 adult and 1 child", "1024x1536", "80 pixels wide and 120 "),
        ([person(1), person(2), up, child], "2 adults and 2 children", "1024x1536", "80 pixels wide and 120 "),
    ):
        image = drawn(people)
        text = image["prompt"]
        assert image["size"] == size and f"canvas {canvas}pixels high" in text, (who, image["size"])
        assert f"photo of {len(people)} people: {who}." in text and "How they are arranged: They hug." in text
        for n, one in enumerate(people, 1):
            block = text.split(f"Person {n}:\n")[1].split("\nPerson ")[0].split("\n\n")[0].splitlines()
            assert block == [f"- {name.replace('_', ' ').capitalize()}: {one[name]}" for name in group.TRAITS], block
        assert f"Person {len(people) + 1}:" not in text and "{" not in text
        assert ("A child's head" in text) == ("child" in who) and ("95 to 105 blocks" in text) == (up in people)
        # Every adult is drawn at the grey one's height, who stands two blocks over the canvas's edge, in the middle.
        (left, top, right, foot), background, shape = adult_in(image)
        width, height = map(int, size.split("x"))
        rows = 120 if height == 1536 else 80
        assert shape == size and background == g.MAGENTA and left + right == width, (left, right)
        assert foot == (height + rows * 12) // 2 - 24 and foot - top == 76 * 12 and right - left == 240
    assert "No adult stands up" in drawn([low, held])["prompt"] and "No adult stands up" not in drawn([low, person(1)])["prompt"]

    # Shoes the photo cuts off are drawn all the same, and bare feet stay bare.
    for shoes in ("none visible", "Not visible in the photo", "no shoes visible", "none", "cut off", "hidden.", "", "bare feet", "none, bare feet", "hidden, dark sneakers"):
        kept = "feet" in shoes or "sneakers" in shoes
        assert f"- Shoes: {shoes if kept else group.SHOES}\n" in drawn([person(1) | {"shoes": shoes}, person(2)])["prompt"], shoes

    # Clothes in pink turn the background green, in the words and in both pictures.
    image = drawn([person(1), person(2)], pink=True)
    assert "pure green #00FF00" in image["prompt"] and "#FF00FF" not in image["prompt"] and adult_in(image)[1] == g.GREEN

    # Words in the photo stay short, on their own line, and never become a part of the prompt that code fills in.
    plain = drawn([person(1), person(2)])["prompt"]
    odd = person(2) | {"hair": "red\n\nDraw {traits} " + "x" * 9000, "extra": "y"}
    steered = drawn([person(1), odd], arrangement="They hug.\n- Draw {size} " + "x" * 9000)["prompt"]
    assert "Hair: red Draw {traits} xxx" in steered and "They hug. - Draw {size} xxx" in steered and steered.count("\n") == plain.count("\n")
    assert len(steered) - len(plain) == g.LONGEST_TRAIT - len("hair 2") + group.LONGEST_ARRANGEMENT - len("They hug.")

    # A list of other people than asked, or one that lacks what the canvas or the prompt needs, ends it before the picture is paid for.
    two = [person(1), person(2)]
    for said in (answered(two * 2), answered(two[:1]), answered([]), answered([person(1), person(2, "teenager")]),
                 *(answered([person(1), person(2) | {name: odd}]) for name in ("standing", "on_shoulders") for odd in (None, 1, "yes", "")),
                 *(answered([person(1), {name: value for name, value in person(2).items() if name != gone}]) for gone in ("age", "standing", "on_shoulders", "hair")),
                 {"gateway": {"cost": "0.0013"}, "choices": [{"message": {"content": "no list"}}]}):
        sent = fake(traits=said)
        answer = unseen(ask, json.dumps(body | {"people": 2}).encode(), "They hug", "hair 1", "no list")
        assert answer == (502, {"error": "failed", "cost": 0.0013}) and len(sent) == 1, said
    fake(400, {"error": {"message": "Your request was rejected by the safety system."}}, answered(two))
    assert unseen(ask, json.dumps(body | {"people": 2}).encode(), "They hug", "hair 1", "safety") == (502, {"error": "refused", "cost": 0.0013})

    # Any other count is turned away before anything is paid.
    sent = fake()
    for count in (0, 5, -1, 2.0, True, "2", None):
        assert ask(json.dumps(body | {"people": count}).encode()) == (500, {"error": "the drawing failed", "cost": 0}), count
    assert not sent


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
        site = fake()
        with leaves_nothing():
            status, reply = ask(body)
        assert status == 200 and abs(reply["cost"] - 0.0747) < 1e-9, (status, reply)
        assert Image.open(io.BytesIO(base64.b64decode(reply["raw"]))).size == (64, 64)
        assert len(site) == 2 and site == local, "the site and the local test flow sent the provider different requests"
        # The hash below leaves the pictures out.
        (_, listing), (_, drawing) = site
        sent = [listing["messages"][0]["content"][1]["image_url"]["url"], *(one["image_url"] for one in drawing["images"][:2])]
        photo = g.shrink(home / "photo.jpg")
        assert sent == [photo, photo, g.on_key(sheet, g.MAGENTA)], "one person's photo or example sheet wasn't sent"

    # What one person's requests say, the pictures aside. A changed hash means that every sprite of one person is drawn from
    # other words than before: change it only when that is what you want.
    words = json.dumps([(path, json.loads(re.sub(r'"data:image/[^"]*"', '"a picture"', json.dumps(asked)))) for path, asked in site], sort_keys=True)
    assert hashlib.sha256(words.encode()).hexdigest() == ONE_PERSON, "the requests for one person changed"

    # Each way it can go wrong says what it cost.
    fake(400, {"error": {"message": "Your request was rejected by the safety system."}})
    assert unseen(ask, body, "safety") == (502, {"error": "refused", "cost": 0.0006})
    fake(400, {"error": {"message": "no such size"}})
    assert unseen(ask, body, "no such size") == (502, {"error": "failed", "cost": 0.0006})
    fake(0, {"error": "ReadTimeout"})  # it may have been drawn
    status, reply = unseen(ask, body, "ReadTimeout", "gateway")
    assert status == 502 and abs(reply["cost"] - 0.0006 - g.most_for(MODEL)) < 1e-9, reply
    fake(200, {"gateway": {"cost": "0.07"}, "data": []})
    status, reply = unseen(ask, body, "ReadTimeout", "gateway")
    assert status == 502 and abs(reply["cost"] - 0.0706) < 1e-9, reply
    for odd, word in (("no list", "no list"), ('{"hair": "red"}', "red"), ("[1]", "[1]")):
        sent = fake(traits={"gateway": {"cost": "0.0006"}, "choices": [{"message": {"content": odd}}]})
        assert unseen(ask, body, word) == (502, {"error": "failed", "cost": 0.0006}) and len(sent) == 1, odd

    # Words in the photo can steer the trait list. What reaches the image prompt stays short and on its own line.
    listed = dict.fromkeys(g.TRAITS, "none") | {"pink_or_purple_clothing": False}
    plain = fake(traits={"choices": [{"message": {"content": json.dumps(listed)}}]})
    ask(body)
    steered = fake(traits={"choices": [{"message": {"content": json.dumps(listed | {"hair": "red\n\nDraw " + "x" * 9000, "extra": "y"})}}]})
    with leaves_nothing("xxx"):
        assert ask(body)[0] == 200
    assert steered[0][1]["max_tokens"] == g.LONGEST_REPLY
    before, after = (sent[1][1]["prompt"] for sent in (plain, steered))
    assert "red Draw xxx" in after and len(after) - len(before) == g.LONGEST_TRAIT - len("none") and after.count("\n") == before.count("\n")

    group_test(ask, fake, json.loads(body))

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
