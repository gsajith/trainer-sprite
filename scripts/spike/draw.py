# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==13.0.0", "requests==2.34.2", "numpy==2.5.5", "scipy==1.18.1"]
# ///
"""The drawing step on the site: a photo, the example sheet and a mannequin -> a raw picture and what it cost.
For a photo of several people the mannequin is the grey adult, and all of them are in the one picture: two to four with
group.py, and five or more, whom nobody has counted yet, with large_group.py.

  uv run draw.py --self-test
      checks it, and api/draw.py, against a fake provider

The site runs draw() in api/draw.py. For one person the prompts, pictures and calls are those of generate.py, which
the local test flow runs too (one_sprite.py). That one adds its folder, daily spend limit and one-at-a-time lock, and
this one has none of them.
"""
import argparse, base64, contextlib, functools, hashlib, io, json, math, os, re, sys, tempfile, threading, urllib.error, urllib.request
from http.server import ThreadingHTTPServer
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from typing import NamedTuple

import generate as g
import group
import large_group
from PIL import Image

REFUSED = "safety system"  # how the provider words its refusals, with a 400


class Drawn(NamedTuple):
    raw: bytes | None  # a PNG, or for a large group a WebP with the same pixels
    cost: float  # dollars. The most it could be when the provider named no price
    problem: str | None  # "refused" when the provider won't draw this photo, or "failed"
    status: int  # the provider's last answer, 0 for none
    seconds: float
    people: int | None = None  # how many a large group has, as counted from the photo


class MayBePaid(Exception):
    """Something broke after a call went out, so nobody knows what the drawing cost."""


def draw(model, photo, sheet, mannequin, people=1):
    """One picture of everybody from the bytes of three. For five or more, people is large_group.MORE.
    Any error but MayBePaid comes before the first call, when nothing was paid."""
    large = people == large_group.MORE
    if not large and (type(people) is not int or not 1 <= people <= group.MOST):
        raise ValueError("neither one to four people nor more")
    photo = g.shrink(io.BytesIO(photo))
    sheet, mannequin = (Image.open(io.BytesIO(data), formats=["PNG"]).convert("RGBA") for data in (sheet, mannequin))
    grey = g.mannequin(mannequin, "trainer") if people == 1 else group.adult(mannequin)
    try:
        return drawn(model, photo, sheet, grey, people, large)
    except Exception as error:
        raise MayBePaid(type(error).__name__) from None


def drawn(model, photo, sheet, grey, people, large):
    """The two paid calls and what came of them."""
    status, data, waited = g.ask_traits(photo) if people == 1 else large_group.ask_traits(photo) if large else group.ask_traits(photo, people)
    cost, counted = paid(g.VISION_MODEL, status, data), None
    try:
        if people == 1:
            (prompt, pictures), size = g.inputs("trainer", model, photo, g.read_traits(data), sheet, grey), g.SIZE
        elif large:
            listed = large_group.read_traits(data)
            prompt, pictures, size = large_group.inputs(photo, listed, sheet, grey)
            counted = listed.number
        else:
            prompt, pictures, size = group.inputs(photo, group.read_traits(data, people), sheet, grey)
    except Exception:  # whatever the reply was, it holds no trait list of this many people
        return Drawn(None, cost, "failed", status, waited)

    status, data, seconds = g.image_call(model, prompt, pictures, size)
    cost += paid(model, status, data, **({"most": large_group.MOST_PER_PICTURE} if large else {}))
    picture = g.picture_in(data) if status == 200 else None
    problem = None if picture else "refused" if status == 400 and REFUSED in json.dumps(data) else "failed"
    pack = large_group.webp_bytes if large else g.png_bytes
    return Drawn(picture and pack(picture), cost, problem, status, round(waited + seconds, 1), counted)


def paid(model, status, data, **held):
    return g.charge({"model": model, "status": status, "cost_usd": g.find_cost(data)} | held)


ROOT = Path(__file__).resolve().parents[2]
MODEL = "openai/gpt-image-2.6-sunburst"
# What a picture of each size takes in output tokens at medium quality, for the self-test. "Billed" is from the paid run of
# 2026-12-28 in docs/cost-log.md. "Guess" is no bill of ours: it is what OpenAI's calculator gave on 2026-12-28
# (developers.openai.com/api/docs/guides/image-generation), which gives the two billed numbers too.
OUTPUT_TOKENS = {
    "1024x1024": 1449,  # guess
    "1536x1024": 1132,  # guess
    "1024x1536": 1132,  # guess
    "2304x1152": 1109,  # billed
    "1536x1536": 2073,  # billed
}
ONE_PERSON = "683554822bc6109e6130f29d3d4bed0facbf2097434d7182450251ee84f2f312"


# Replies of the trait model that something else than itself or the reply limit ended, or that say nothing.
ENDED = (*({"finish_reason": why} for why in ("content_filter", "content-filter", "SAFETY", "error", None)),
         *({"message": {"content": text}} for text in ("", " ", None, 3)), {"message": {"content": "{}", "refusal": "I can't describe Person 1"}})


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


def no_phone(asked, prompt):
    """A mirror selfie is drawn without its phone (issue #133): the list doesn't name it, and the picture leaves it out and lowers the arm."""
    assert re.search(r"carried object[^:]* no phone|carried object other than a phone", asked), "the trait list may name a phone"
    assert "A phone is never drawn." in prompt and "let the arm that held it hang relaxed at the side" in prompt, "a phone may be drawn"
    assert "except an arm that holds up a phone" in prompt, "the arm that holds a phone is copied from the photo"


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
        return {"gateway": {"cost": "0.0013"}, "choices": [{"message": {"content": json.dumps(said)}, "finish_reason": "stop"}]}

    def drawn(people, pink=False, numbers=None, **more):
        """The two requests for these people, the second one checked against the first."""
        said = answered(people, pink, **more)
        if numbers:
            said["choices"][0]["message"]["content"] = said["choices"][0]["message"]["content"].replace(*numbers)
        sent = fake(traits=said)
        with leaves_nothing("They hug", *(one["hair"] for one in people), "Person 1"):
            status, reply = ask(json.dumps(body | {"people": len(people)}).encode())
        assert status == 200 and abs(reply["cost"] - 0.0754) < 1e-9, (status, reply)
        [(_, asked), (path, image)] = sent
        assert path == "/images/edits" and asked["max_tokens"] == group.LONGEST_REPLY
        words, seen = asked["messages"][0]["content"]
        assert f"the {len(people)} people" in words["text"]
        no_phone(words["text"], image["prompt"])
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

    # A null is written as "None", and asks for plain shoes.
    prompt = drawn([person(1) | {"top": None, "shoes": None}, person(2)])["prompt"]
    assert "- Top: None\n" in prompt and f"- Shoes: {group.SHOES}\n" in prompt and "arranged: None\n" in drawn([person(1), person(2)], arrangement=None)["prompt"]

    # Clothes in pink turn the background green, in the words and in both pictures.
    image = drawn([person(1), person(2)], pink=True)
    assert "pure green #00FF00" in image["prompt"] and "#FF00FF" not in image["prompt"] and adult_in(image)[1] == g.GREEN

    # Words in the photo stay short, on their own line, and never become a part of the prompt that code fills in.
    plain = drawn([person(1), person(2)])["prompt"]
    odd = person(2) | {"hair": "red\n\nDraw {traits} " + "x" * 9000, "extra": "y"}
    steered = drawn([person(1), odd], arrangement="They hug.\n- Draw {size} " + "x" * 9000)["prompt"]
    # A line break in a value counts each of its letters as a token, so 60 tokens are few of them.
    assert f"- Hair: red Draw {{traits}} {'x' * 45}\n" in steered and f"They hug. - Draw {{size}} {'x' * 101}\n" in steered, "a value of a group isn't cut to its tokens"
    assert steered.count("\n") == plain.count("\n") and "caf\u00e9" not in drawn([person(1) | {"top": "caf\u00e9 shirt"}, person(2)])["prompt"]
    assert "- Size: 0.50\n" in drawn([person(1) | {"size": 0.5}, person(2)], numbers=("0.5", "0.50"))["prompt"], "a number isn't kept as it was written"

    # A list of other people than asked, or one that lacks what the canvas or the prompt needs, ends it before the picture is paid for.
    two = [person(1), person(2)]
    for said in (answered(two * 2), answered(two[:1]), answered([]), answered([person(1), person(2, "teenager")]),
                 *(answered([person(1), person(2) | {name: odd}]) for name in ("standing", "on_shoulders") for odd in (None, 1, "yes", "")),
                 *(answered([person(1), {name: value for name, value in person(2).items() if name != gone}]) for gone in ("age", "standing", "on_shoulders", "hair")),
                 *(answered([person(1), person(2) | {"hair": odd}]) for odd in (True, ["red"])), answered(two, arrangement=["red"]),
                 {"gateway": {"cost": "0.0013"}, "choices": [{"message": {"content": "no list"}, "finish_reason": "stop"}]},
                 *(answered(two) | {"choices": [answered(two)["choices"][0] | ended]} for ended in ENDED)):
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


def group_text():
    """Tokens in the longest prompt for two to four people, counted as under_the_hold says: four of them, with every value cut to its
    tokens. A person's labels count as in a large group."""
    grey, photo = Image.new("RGBA", (20, 76)), g.shrink(io.BytesIO(g.png_bytes(Image.new("RGB", (9, 9)))))
    longest = 0
    for value in ("?! " * 99, "Zq" * 99, "caf\u00e9 " * 99, "1 " * 99):
        for ways in ({"standing": True}, {"standing": False}, {"standing": True, "on_shoulders": True}):
            people = [dict.fromkeys(group.TRAITS, value) | {"age": age, "on_shoulders": False} | ways for age in ("adult", "child", "child", "child")]
            said = {"arrangement": value * 9, "people": people, "pink_or_purple_clothing": False}
            traits = group.read_traits({"choices": [{"message": {"content": json.dumps(said)}, "finish_reason": "stop"}]}, len(people))
            prompt, _, _ = group.inputs(photo, traits, grey, grey)
            values = [traits["arrangement"], *(one[name] for one in traits["people"] for name in group.TRAITS)]
            assert all(value in prompt for value in values) and len(values) == 1 + 4 * 14
            most = [int(long * g.TOKENS_EACH) for long in (group.LONGEST_ARRANGEMENT, *[g.LONGEST_TRAIT] * 56)]
            assert all(g.tokens(value, 999) <= few for value, few in zip(values, most)), "a value of a group takes more tokens than it may"
            longest = max(longest, (len(prompt) - sum(map(len, values))) / 4 + 4 * large_group.LABELS + sum(most))
    return longest


def under_the_hold(module, text, most, sheet):
    """Checks that a picture on any canvas of group.py or large_group.py costs at most what is held for it, with this many tokens of text.
    Dollars per million tokens, as in docs/traffic-and-cost.md: 5 for text, 8 for pictures and 30 out. OUTPUT_TOKENS has what comes
    out. Our own English counts as 4 characters to a token (it has 4.3), and what the list says by generate.tokens."""
    canvases = [one for one in vars(module).values() if isinstance(one, group.Canvas)]
    assert canvases, f"{module.__name__}.py has no canvas to check"
    for canvas in canvases:
        size = f"{canvas.width}x{canvas.height}"
        assert size in OUTPUT_TOKENS, f"OUTPUT_TOKENS doesn't say what a picture of {size} takes, a canvas of {module.__name__}.py"
        pictures = (1024, 1024), sheet, (canvas.width, canvas.height)
        seen = sum(min(math.ceil(wide / 32) * math.ceil(tall / 32), 1536) for wide, tall in pictures)
        picture_cost = text * 5e-6 + seen * 8e-6 + OUTPUT_TOKENS[size] * 30e-6
        assert picture_cost <= most, ("dearer than what is held for it", size, picture_cost)


def written_test():
    """What a value of a trait list becomes in the prompt, and how its tokens are counted."""
    # What OpenAI's tokenizer counts. token_counts.json says how it was made.
    counts = json.loads(Path(__file__).with_name("token_counts.json").read_text())
    for value, real in (counts["plain English"] | counts["other"]).items():
        assert g.tokens(value, g.LONGEST_TRAIT) >= real, ("counted too low", value)
    english = counts["plain English"]
    assert len(english) > 200 and sum(g.tokens(value, g.LONGEST_TRAIT) for value in english) <= 1.5 * sum(english.values()), "plain English is counted too high"
    for value in english:
        assert g.written(value, g.LONGEST_TRAIT)[0] == value[:g.LONGEST_TRAIT], ("plain English is changed", value)
    assert [g.tokens(text, 99) for text in ("brown", "red brown", "caf\u00e9 brown", "red  brown", "red\nbrown", "a 1200!", "1e+15")] == [3, 3, 9, 8, 8, 5, 5], "a word that can take more than it did in the reply is counted too low"

    most = int(200 * g.TOKENS_EACH)
    # As many characters as the tokens allow, give or take a space.
    for value in ("?" * 999, "Zq" * 999, "caf\u00e9 " * 99, "1 " * 99, "word " * 99):
        text, count = g.written(value, 200)
        whole = g.plain(value, 200)
        assert whole.startswith(text) and count == g.tokens(value, len(text)) <= most and (text == whole or g.tokens(value, len(text) + 2) > most), (value, text)  # a space takes none
    assert g.written("\x00 red\x1b[2J\x08\x7f\r\n \u2028 caf\u00e9\t", 200)[0] == "red [2J cafe", "a value isn't one plain line"
    for value, said in (("\u00bd of the tallest", "1/2 of the tallest"), ("1\u00bd heads", "1 1/2 heads"), ("0.5\u20130.6", "0.5-0.6"), ("a man\u2019s \u201cred\u201d coat", "a man's \"red\" coat"),
                        ("red\u2022blue \u2192 5\u00d73", "red blue 5 3"), ("\u9ed2\u3044", g.AS_PHOTO), (" ", g.AS_PHOTO)):
        assert g.written(value, 200)[0] == said, ("a sign or another script changes what a value says", value)
    for sign in "\u2019\u2014":
        assert len(g.written(sign + "dark green hoodie over a white shirt " * 9, 200)[0]) == 200, "one typographic sign cuts plain English short"
    assert g.written(None, 200) == ("None", 2), "null isn't written as None"
    for odd in (True, 3, ["red"], {"a": "red"}):
        try:
            g.written(odd, 200)
        except ValueError:
            continue
        raise AssertionError(f"{odd} was written into the prompt")


def large_group_test(ask, fake, body):
    """Photos of five or more people, whom the trait list counts: any reply gives a picture, and only a failed call or a refusal doesn't."""
    lg = large_group
    Image.init()  # Pillow loads its formats now, so that Python's own cache of them isn't taken for a file of ours
    grey = Image.new("RGBA", (80, 80))
    grey.paste((90, 90, 90, 255), (30, 2, 50, 78))  # 76 blocks tall
    real_sheet = Image.open(io.BytesIO(base64.b64decode(body["sheet"]))).size
    sheet = Image.new("RGBA", (9, 9))  # small, as this one is sent over and over
    sheet.paste((200, 0, 0, 255), (3, 3, 6, 6))
    sheets = {key: g.on_key(sheet, key) for key in (g.MAGENTA, g.GREEN)}
    body = body | {name: base64.b64encode(g.png_bytes(im)).decode() for name, im in (("sheet", sheet), ("mannequin", grey))}

    @functools.cache
    def photo_of(*size):
        return g.png_bytes(Image.effect_noise(size, 80).convert("RGB"))

    def person(n):
        return {name: f"{name[0]}{i}-{n}" for i, name in enumerate(group.TRAITS)}

    def reply(count, people, pink=False, arrangement="In two rows."):
        """What the model writes, in the order it is asked for."""
        return json.dumps({"count": count, "pink_or_purple_clothing": pink, "arrangement": arrangement, "people": people})

    def answered(text, **more):
        return {"gateway": {"cost": "0.0041"}, "choices": [{"message": {"content": text}, "finish_reason": "stop"} | more]}

    def request(photo):
        return json.dumps(body | {"people": "more", "photo": base64.b64encode(photo).decode()}).encode()

    def drawn(text, shape=(120, 90), key=g.MAGENTA, **more):
        """The prompt and the number that comes back, with everything else about the two requests checked."""
        photo = photo_of(*shape)
        sent = fake(traits=answered(text, **more))
        with leaves_nothing("In two rows", "h2-1", "Person 1"):
            status, said = ask(request(photo))
        assert status == 200 and abs(said["cost"] - 0.0782) < 1e-9, (status, said)
        raw = Image.open(io.BytesIO(base64.b64decode(said["raw"])))
        assert raw.format == "WEBP" and raw.convert("RGB").tobytes() == Image.new("RGB", (64, 64), g.MAGENTA).tobytes(), "the picture isn't the one that was drawn"
        assert [path for path, _ in sent] == ["/chat/completions", "/images/edits"], "not one call for the list and one for the picture"
        (_, asked), (_, image) = sent
        words, seen = asked["messages"][0]["content"]
        assert asked["max_tokens"] == lg.LONGEST_REPLY and "{people}" not in words["text"]
        photo = g.shrink(io.BytesIO(photo))
        assert [seen["image_url"]["url"], *(one["image_url"] for one in image["images"][:2])] == [photo, photo, sheets[key]], "the photo or the example sheet of a large group wasn't sent"
        prompt = image["prompt"]
        no_phone(words["text"], prompt)
        wide = shape[0] > shape[1]
        size, columns, rows, block = ("2304x1152", 256, 128, 9) if wide else ("1536x1536", 192, 192, 8)
        assert image["size"] == size and f"{columns} pixels wide and {rows} pixels high" in prompt and f"a {block} by {block} block" in prompt, image["size"]
        assert "{" not in prompt.replace("Draw {", ""), "something in the prompt wasn't filled in"
        assert ("magenta #FF00FF" in prompt) == (key == g.MAGENTA) and ("green #00FF00" in prompt) == (key == g.GREEN)
        picture = Image.open(io.BytesIO(base64.b64decode(image["images"][2]["image_url"].split(",")[1])))
        assert "%dx%d" % picture.size == size and picture.getpixel((0, 0)) == key
        assert dict((color, n) for n, color in picture.getcolors())[90, 90, 90] == 20 * 76 * block * block, "not one grey adult"
        assert picture.getpixel((picture.width // 2, picture.height - 2 * block - 1)) == (90, 90, 90) != picture.getpixel((picture.width // 2, picture.height - 2 * block))
        costs[:] = [asked, image]
        return prompt, said["people"]

    costs = []  # the last two requests

    def holds(prompt, people):
        """Whether exactly these are described, in this order."""
        blocks = [f"Person {n}:\n" + "\n".join(f"- {name.replace('_', ' ').capitalize()}: {one[name]}" for name in group.TRAITS) for n, one in enumerate(people, 1)]
        return "\n".join(blocks) + "\n\nView:" in prompt and prompt.count("\nPerson ") == len(people) if people else "\nPerson " not in prompt

    everybody = [person(n) for n in range(1, 41)]
    briefly = [{name: chr((97 if n < 26 else 65) + i) + chr(97 + n % 26) for i, name in enumerate(group.TRAITS)} for n in range(40)]  # a real reply ends at about 17
    for people in (everybody[:5], everybody[:21], briefly):
        count = len(people)
        for shape in ((120, 90), (90, 90), (90, 120)):
            prompt, number = drawn(reply(count, people), shape)
            assert number == count and holds(prompt, people), "somebody described is missing from the prompt"
            assert prompt.count(f"the {count} people in image 1") == 1 and f"Draw exactly {count} people." in prompt and "How they are arranged: In two rows." in prompt
            assert "there are more in image 1" not in prompt

    # A crowd of more than 40 is about so many, and whoever fits the list is described.
    for count in (41, 500):
        prompt, number = drawn(reply(count, everybody[:15]))
        assert number == count and holds(prompt, everybody[:15]) and f"Draw a crowd of about {count} people" in prompt and "exactly" not in prompt
        assert "15 are described here, and there are more in image 1" in prompt

    # A list that was cut off keeps everybody who was described in full, and the others come from the photo.
    whole = reply(21, everybody[:21])
    for at in (whole.index('"t7-13') + 3, whole.index('{"who": "w0-13'), whole.index('{"who": "w0-13') - 2):
        prompt, number = drawn(whole[:at])
        assert number == 21 and holds(prompt, everybody[:12]), "a list that was cut off isn't used as far as it goes"
        assert "12 are described here, and there are more in image 1" in prompt and "Draw exactly 21 people." in prompt
    prompt, number = drawn(whole[:whole.index("two rows")])
    assert number == 21 and holds(prompt, []) and "arranged: as in image 1\n" in prompt and "Nobody is described here" in prompt

    # Whoever lacks a value is left to the photo, alone. Words around the list don't matter.
    lacking = [everybody[0], {name: value for name, value in person(2).items() if name != "hair"}, person(3) | {"top": ["red"]}, *everybody[3:6]]
    prompt, number = drawn(f"Here it is:\n```json\n{reply(6, lacking)}\n```")
    assert number == 6 and holds(prompt, [everybody[0], *everybody[3:6]]) and "4 are described here" in prompt

    # A null is written, as for fewer people.
    prompt, _ = drawn(reply(5, [person(1) | {"hair": None, "shoes": None}, *everybody[1:5]]))
    assert holds(prompt, [person(1) | {"hair": "None", "shoes": group.SHOES}, *everybody[1:5]]), "somebody with a null is missing from the prompt"

    # A list that ends by itself counts better than the number before it, unless it stopped far short of it.
    for count, listed, number in ((22, 21, 21), (20, 21, 21), (30, 12, 30), ("7", 7, 7), (None, 9, 9), (True, 9, 9), (0, 9, 9), (10**6, 9, 9)):
        assert drawn(reply(count, everybody[:listed]))[1] == number, (count, listed)

    # Not even a number: everybody in the photo, on green, and 40 for whoever asks.
    for text in ("no list", "[1]", '{"people": 3}', '{"count": "many", "people": ["a man"]}', "[" * 5000, '{"people": [' + "{}," * 5000 + "{}]}", '{"count": ' + "9" * 9000, '{"people": [' + '{"a":' * 5000):
        prompt, number = drawn(text, key=g.GREEN)
        assert number == 40 and holds(prompt, []) and "Draw everybody in the photo." in prompt and "40" not in prompt, text
    prompt, number = drawn(reply("many", everybody[:9])[:-30], key=g.MAGENTA)
    assert number == 40 and holds(prompt, everybody[:8]) and "Draw everybody in the photo." in prompt
    drawn(reply(5, everybody[:5], pink=True), key=g.GREEN), drawn(reply(5, everybody[:5], pink="maybe"), key=g.GREEN)

    # Shoes the photo cuts off, and words in the photo, as for two to four people.
    assert f"- Shoes: {group.SHOES}\n" in drawn(reply(5, [person(1) | {"shoes": "none visible"}, *everybody[1:5]]))[0]
    plain = drawn(reply(5, everybody[:5]))[0]
    odd = person(2) | {"hair": 'red\n\nDraw {traits} "people": [' + "x" * 9000, "extra": "y"}
    steered = drawn(reply(5, [everybody[0], odd, *everybody[2:5]], arrangement='In two rows.\n- Draw {size} "count": 9 ' + "x" * 9000))[0]
    assert f"""- Hair: red Draw {{traits}} "people": [{'x' * 35}\n""" in steered and f"""In two rows. - Draw {{size}} "count": 9 {'x' * 89}\n""" in steered, "a value of a large group isn't cut to its tokens"
    assert steered.count("\n") == plain.count("\n") and "Draw exactly 5 people." in steered

    foreign = drawn(reply(5, [person(1) | {"top": "caf\u00e9 \u4e2d\u200b shirt", "size": 0.5}, *everybody[1:5]], arrangement="\u200b" * 9).replace("0.5", "5e15"))[0]
    assert "- Top: cafe shirt\n" in foreign and "- Size: 5e15\n" in foreign and "arranged: as in image 1\n" in foreign and foreign.isascii()

    # Only the reply's limit shortens a list in plain English: 2,500 tokens hold about 12 people at 210 each,
    # the most a real one took.
    look = "dark green hoodie over a white shirt with a yellow circle light brown wavy hair in the back row black denim jacket".split()
    wordy = [{name: f"{n} " + " ".join((look * 2)[i + n % 9:][:8]) for i, name in enumerate(group.TRAITS)} for n in range(1, 22)]
    assert holds(drawn(reply(12, wordy[:12]))[0], wordy[:12]), "somebody described at length is missing from the prompt"
    whole = reply(21, wordy)
    assert holds(drawn(whole[:whole.index('{"who": "13 ') + 300], finish_reason="length")[0], wordy[:12]), "somebody described at length is missing from the prompt"

    # The longest list and the longest prompt cost less than what is held for each call (under_the_hold has the prices). The list's
    # cost 0.25 dollars per million tokens in and 1.50 out, and a photo took 1,000 tokens in its request.
    ours = 0  # the longest of the prompt without what the list says
    arrangement = g.written("?" * 999, group.LONGEST_ARRANGEMENT)
    for value in ("word " * 99, "?! " * 99, "Zq" * 99, 1e15, 9):
        prompt, _ = drawn(reply(60, [{name: value for name in group.TRAITS}] * 60, arrangement="?" * 999), (90, 90))
        told = prompt.split("Do not mix up their traits:\n")[1].split("\n\nView:")[0]
        values, people = re.findall(r"(?m)^- [^:]+: (.*)$", told), told.count("Person ")
        one = lg.LABELS + 14 * g.tokens(values[0], 999)
        assert len(values) == 14 * people and len(set(values)) == 1, "the list isn't cut between two people"
        assert people * one + arrangement[1] <= lg.LONGEST_LIST < (people + 1) * one + arrangement[1], "the list isn't as long as it may be"
        ours = max(ours, (len(prompt) - len(told) - len(arrangement[0])) / 4)
    asked, _ = costs
    list_cost = (len(asked["messages"][0]["content"][0]["text"]) / 4 + 1000) * 0.25e-6 + asked["max_tokens"] * 1.5e-6
    assert list_cost <= g.most_for(g.VISION_MODEL), ("dearer than what is held for it", list_cost)
    under_the_hold(lg, ours + lg.LONGEST_LIST, lg.MOST_PER_PICTURE, real_sheet)
    for name, picture in (("MOST_COST", g.most_for(MODEL)), ("MOST_LARGE_COST", large_group.MOST_PER_PICTURE)):
        most = float(re.search(rf"\b{name} = ([\d.]+)", (ROOT / "lib/draw.ts").read_text())[1])
        assert abs(g.most_for(g.VISION_MODEL) + picture - most) < 1e-9, "lib/draw.ts has another most than the two calls add up to"

    # What each failure costs. The provider's own filter ends it, too.
    good = answered(whole)
    for traits in ({"error": "no such model"}, *(answered(whole, **ended) for ended in ENDED)):
        sent = fake(traits=traits | {"gateway": {"cost": "0.0041"}})
        answer = unseen(ask, request(photo_of(120, 90)), "Person 1", "h2-1")
        assert answer == (502, {"error": "failed", "cost": 0.0041}) and len(sent) == 1, "a picture was paid for after the provider's filter or a failed call"
    assert drawn(whole, finish_reason="length")[1] == 21
    fake(400, {"error": {"message": "Your request was rejected by the safety system."}}, good)
    assert unseen(ask, request(photo_of(120, 90)), "h2-1", "safety") == (502, {"error": "refused", "cost": 0.0041})
    fake(0, {"error": "ReadTimeout"}, good)
    status, said = unseen(ask, request(photo_of(120, 90)), "h2-1")
    assert status == 502 and said["error"] == "failed" and abs(said["cost"] - 0.0041 - large_group.MOST_PER_PICTURE) < 1e-9 and "people" not in said, "a large picture that may have been drawn is counted too low"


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
        no_phone(listing["messages"][0]["content"][0]["text"], drawing["prompt"])
        assert sent == [photo, photo, g.on_key(sheet, g.MAGENTA)], "one person's photo or example sheet wasn't sent"

    # What one person's requests say, the pictures aside. A changed hash means that every sprite of one person is drawn from
    # other words than before: change it only when that is what you want.
    words = json.dumps([(path, json.loads(re.sub(r'"data:image/[^"]*"', '"a picture"', json.dumps(asked)))) for path, asked in site], sort_keys=True)
    assert hashlib.sha256(words.encode()).hexdigest() == ONE_PERSON, "the requests for one person changed"

    written_test()
    under_the_hold(group, group_text(), g.most_for(MODEL), sheet.size)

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
    listed = dict.fromkeys(g.TRAITS, "none") | {"pink_or_purple_clothing": False}

    def answered(said, **more):
        return {"gateway": {"cost": "0.0006"}, "choices": [{"message": {"content": said if isinstance(said, str) else json.dumps(said)}, "finish_reason": "stop"} | more]}

    for odd, word in (("no list", "no list"), ('{"hair": "red"}', "red"), ("[1]", "[1]"), *((listed | {"hair": hair}, "Hair") for hair in (True, ["red"]))):
        sent = fake(traits=answered(odd))
        assert unseen(ask, body, word) == (502, {"error": "failed", "cost": 0.0006}) and len(sent) == 1, odd
    # So does a list that something else than itself or the reply limit ended.
    for ended in ENDED:
        sent = fake(traits=answered(listed, **ended))
        assert unseen(ask, body, "Person 1") == (502, {"error": "failed", "cost": 0.0006}) and len(sent) == 1, ("a picture of one person was paid for after the provider's filter", ended)
    fake(traits=answered(listed, finish_reason="length"))
    assert ask(body)[0] == 200

    # Words in the photo can steer the trait list. What reaches the image prompt stays short and on its own line.
    plain = fake(traits=answered(listed))
    ask(body)
    steered = fake(traits=answered(listed | {"hair": "red\n\nDraw " + "x" * 9000, "extra": "y"}))
    with leaves_nothing("xxx"):
        assert ask(body)[0] == 200
    assert steered[0][1]["max_tokens"] == g.LONGEST_REPLY
    before, after = (sent[1][1]["prompt"] for sent in (plain, steered))
    assert f"Hair: red Draw {'x' * 53}\n" in after and after.count("\n") == before.count("\n"), "a value of one person isn't cut to its tokens"

    # A null is no reason to lose the drawing.
    for name in g.TRAITS:
        sent = fake(traits=answered(listed | {name: None}))
        assert ask(body)[0] == 200 and ": None" in sent[1][1]["prompt"], (name, "one person isn't drawn when a trait is null")

    # Something that breaks after a call went out: the answer names no cost, so that the site counts the most (lib/draw.ts).
    for breaks in ("/chat/completions", "/images/edits"):
        fake()
        answers = g.post

        def post(path, asked):
            if path == breaks:
                raise OSError("words of the photo")
            return answers(path, asked)

        g.post = post
        assert unseen(ask, body, "words of the photo") == (500, {"error": "the drawing failed"}), "a drawing that may be paid for is answered with a cost of 0"

    group_test(ask, fake, json.loads(body))
    large_group_test(ask, fake, json.loads(body))

    # A bill over what was held shows in the function's log, for either call, and the drawing still comes back. One of just that much doesn't.
    drawing = one_sprite.fake(png(Image.new("RGB", (64, 64), g.MAGENTA)))("/images/edits", None)[1]
    for people, most in ((1, g.most_for(MODEL)), ("more", large_group.MOST_PER_PICTURE)):
        for listed, bill, lines in (("0.005", most, []), ("0.0051", most, [f"OVER THE HOLD: {g.VISION_MODEL} billed $0.0051, held $0.005"]),
                                    ("0.005", most + 0.01, [f"OVER THE HOLD: {MODEL} billed ${most + 0.01}, held ${most}"])):
            fake(200, drawing | {"gateway": {"cost": str(bill)}}, {"gateway": {"cost": listed}, "choices": [
                {"message": {"content": json.dumps(dict.fromkeys(g.TRAITS, "none") | {"pink_or_purple_clothing": False})}, "finish_reason": "stop"}]})
            with contextlib.redirect_stdout(io.StringIO()) as printed:
                status, reply = ask(json.dumps(json.loads(body) | {"people": people}).encode())
            assert status == 200 and abs(reply["cost"] - float(listed) - bill) < 1e-9, (status, reply)
            assert [line for line in printed.getvalue().splitlines() if "HOLD" in line] == lines, ("a bill over what was held isn't in the log", printed.getvalue())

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
