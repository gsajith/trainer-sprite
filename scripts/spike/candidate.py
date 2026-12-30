# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==13.0.0", "requests==2.34.2", "numpy==2.5.5", "scipy==1.18.1"]
# ///
"""The model the site draws with against one cheaper candidate, on the same photos, prompts and finish step (issue #295).

  uv run candidate.py --out DIR --store DIR --step prepare
      writes DIR/requests/<id>/ with what both models are sent. Asks for the trait list of a photo without a saved drawing (paid)
  uv run candidate.py --out DIR --step draw --who current|candidate [--only ID] [--calls 35] [--replay]
      one drawing per photo (paid), up to this many calls to the candidate in DIR. --replay reads the saved replies again and calls nothing
  uv run candidate.py --out DIR --step sheet
      finishes and measures every drawing, and writes sheet-N.png with the two models as A and B, in a random order per photo
  uv run candidate.py --out DIR --step table [--fewer 2] [--credits USED --credits-out EACH]
      opens the key once DIR/verdicts.json has every photo, and writes results.csv and results.md
  uv run candidate.py --self-test

DIR/photos.json lists the photos: id, photo (a path from DIR), people, and for one with a saved drawing of the current model
"saved": raw, cost, seconds, and the traits or the whole prompt it was drawn from. --store holds examples/ and style/.
A photo with a "way" goes to the candidate with wording and pictures of its own (WAYS), not with the site's. Give each way another id.
DIR/verdicts.json: {id: {"better": "A", "B" or "equal", "A": [what it lost], "B": [...]}}, with the words of KEPT. Faces in a group are hard
to count by script, so for a group "A people" and "B people" may hold the number seen by eye. That one then counts, and the table says so.

The current model is paid with AI_GATEWAY_TOKEN. The candidate is CANDIDATE_MODEL at CANDIDATE_URL, paid with CANDIDATE_KEY.
A call is written to DIR/calls.jsonl before it is sent, and none is sent twice, except one turned away with a 429.
"""
import argparse, base64, contextlib, csv, functools, io, json, os, random, re, tempfile, threading, time, uuid
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np
import requests
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

import generate as g
import group
import snap
from clean import crop, figures, touched, trainer_figure
from clean_group import find_faces
from finish import FORMATS, MOST_PIXELS, MOST_SIDE, Refused, finish
from folders import outside_repo, refuses_repo

CURRENT = "openai/gpt-image-2.6-sunburst"
WHO = ("current", "candidate")
MOST_USD = 2.50  # new calls to the current model and its trait lists
MOST_CALLS = 35  # to the candidate
AT_ONCE = 3
TIMEOUT = 300  # seconds
MOST_BYTES = 30_000_000  # of a returned picture
STOPS = (401, 402, 403, 429)  # the key is refused or held back, so nothing more is sent

# The grid rule, set on saved drawings of the current model before the candidate was called. Those had 0.79 to 0.97 flat blocks and
# repeated at 0.36 to 0.66. Blurred copies of them and photos failed one or both.
SAME = 12  # how far a pixel may be from the color of its block, of 255
FLAT = 0.75  # share of the blocks that are one flat color
REPEATS = 0.30  # how well the edges repeat at the size of a block
HEAD = 14  # rows of a small head
EXTRA = 0.2  # a separate piece this large against the largest is another figure, and a smaller one is a thing somebody carries

# Wording for the candidate itself: the version of its prompt, the size of a sprite pixel in the picture, and whether one finished example goes along.
# It copied the example sheet and the grey figure into its drawings, so neither goes with these.
WAYS = {"words": (1, 12, False), "example": (1, 12, True), "words-small": (1, 8, False), "example-small": (1, 8, True), "words-2": (2, 12, False), "words-2-small": (2, 8, False), "words-3": (3, 12, False)}
EXAMPLES = ("02", "04", "06", "01")  # one for each person

# The pass rule of the issue
EQUAL_OR_BETTER = 0.60  # of the photos
KEPT = ("hair", "skin", "glasses", "hat", "clothes", "figure")  # "figure" is a person missing, doubled or not whole

lock = threading.Lock()
limits = {"calls": MOST_CALLS}


class Stop(Exception):
    """Ends the run. Its message is printed."""


def photos(out, only=None):
    listed = json.loads((out / "photos.json").read_text())
    return [one for one in listed if only in (None, one["id"])]


def log(out):
    path = out / "calls.jsonl"
    return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []


def write_log(out, row):
    with (out / "calls.jsonl").open("a") as file:
        file.write(without_keys(json.dumps(row)) + "\n")


def spent(rows):
    """Dollars of the current model. A call without an end, or without a price, counts as the most it could cost."""
    ends = {row["call"]: g.counted(row | {"cost_usd": row["cost"]}) for row in rows if row["event"] == "end" and row["who"] != "candidate"}
    return sum(ends.get(row["call"], row["most"]) for row in rows if row["event"] == "start" and row["who"] != "candidate")


def start(out, who, photo, model, most):
    """Writes the call down and returns its number, or None when it was made before. Stops at the limits."""
    with lock:
        rows = log(out)
        turned_away = {row["call"] for row in rows if row["event"] == "end" and row["status"] == 429}
        if any(row["event"] == "start" and (row["who"], row["photo"]) == (who, photo) and row["call"] not in turned_away for row in rows):
            return None
        if who == "candidate" and sum(row["event"] == "start" and row["who"] == who for row in rows) >= limits["calls"]:
            raise Stop(f"LIMIT: {limits['calls']} calls to the candidate")
        if who != "candidate" and spent(rows) + most > MOST_USD:
            raise Stop(f"LIMIT: ${spent(rows):.2f} spent, and this call could pass ${MOST_USD:.2f}")
        if missing := [name for name in (("CANDIDATE_MODEL", "CANDIDATE_URL", "CANDIDATE_KEY") if who == "candidate" else ("AI_GATEWAY_TOKEN",)) if not os.environ.get(name)]:
            raise Stop(f"NOT SET: {', '.join(missing)}")
        call = uuid.uuid4().hex  # the two models can be asked by two runs at once
        write_log(out, {"event": "start", "call": call, "who": who, "photo": photo, "model": model, "most": most})
        return call


def end(out, call, who, photo, model, most, status, seconds, cost=None, usage=None):
    with lock:
        write_log(out, {"event": "end", "call": call, "who": who, "photo": photo, "model": model, "most": most,
                        "status": status, "seconds": seconds, "cost": cost, "usage": usage})
        print(f"{who} {photo}: {status}, {seconds} s" + (f", ${cost:.4f}" if cost else ""), flush=True)


def without_keys(text):
    """A reply can quote the key it was sent."""
    for name in ("CANDIDATE_KEY", "AI_GATEWAY_TOKEN"):
        if key := os.environ.get(name):
            text = text.replace(key, "<key>")
    return text


# What is sent

def prepare(out, store):
    """Both models get the same prompt and the same three pictures. A saved drawing's prompt is used as it was."""
    sheet = g.pair_sheet(store / "examples/pairs/trainer", "trainer", g.SCALE["trainer", CURRENT])
    adult = Image.open(store / "style/mannequins-v2" / g.MANNEQUIN["trainer"]).convert("RGBA")
    for one in photos(out):
        folder, saved, people = out / "requests" / one["id"], one.get("saved", {}), one["people"]
        if (folder / "request.json").exists():
            continue
        photo = g.shrink(out / one["photo"])
        grey = Image.open(out / one["mannequin"]).convert("RGBA") if "mannequin" in one else adult
        if "way" in one:
            prompt, pictures, size = own_request(store, photo, json.loads((out / saved["traits"]).read_text()), people, one["way"])
        elif "prompt" in saved:
            prompt, size = (out / saved["prompt"]).read_text(), None
            canvas = next(c for c in (group.SQUARE, group.WIDE, group.TALL) if f"{c.width}x{c.height}" == "%dx%d" % Image.open(out / saved["raw"]).size)
            key = g.GREEN if "#00FF00" in prompt else g.MAGENTA
            pictures, size = (photo, g.on_key(sheet, key), g.on_key(group.guide(group.adult(grey), canvas), key)), f"{canvas.width}x{canvas.height}"
        else:
            traits = json.loads((out / saved["traits"]).read_text()) if "traits" in saved else ask_traits(out, one["id"], photo, people)
            if traits is None:
                print(f"{one['id']}: no trait list, so nothing to send")
                continue
            if people == 1:
                (prompt, pictures), size = g.inputs("trainer", CURRENT, photo, traits, sheet, g.mannequin(grey, "trainer")), g.SIZE
            else:
                prompt, pictures, size = group.inputs(photo, traits, sheet, group.adult(grey))
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "request.json").write_text(json.dumps({"prompt": prompt, "pictures": pictures, "size": size}))


def own_request(store, photo, traits, people, way):
    """What goes to the candidate in a way of WAYS: the prompt, the photo with or without an example, and the size."""
    version, block, example = WAYS[way]
    columns, width = (80, 1024) if people == 1 else (128, 1536)
    canvas = group.Canvas(columns, 80, width * block // 12 // 16 * 16, 1024 * block // 12 // 16 * 16, block)
    key = g.key_for(traits)
    who = traits["people"] if people > 1 else [traits]
    values = {"figures": "exactly one person" if people == 1 else f"exactly {people} people, close together as in the photo",
              "picture": "the full-body sprite of one character" if people == 1 else f"one full-body sprite of a group of {people} characters",
              "pose": "The pose is the one in the photo." if people == 1 else f"{traits['arrangement']} Every figure stands complete and has a face that can be seen.",
              "background": "pure magenta #FF00FF" if key == g.MAGENTA else "pure green #00FF00",
              "example": "" if not example else " Image 2 shows the style: " + ("a finished sprite" if people == 1 else "finished sprites") + " from the same game, of somebody else. "
              "The new sprite has the same size of pixels, the same proportions, outline and shading, and takes its place in the picture.",
              "traits": "\n\n".join(described(one, n if people > 1 else None) for n, one in enumerate(who, 1))}
    prompt = group.filled(f"candidate.v{version}", canvas._asdict() | values)
    pictures = (photo, *([g.on_key(examples(store, people, canvas), key)] if example else []))
    return prompt, pictures, f"{canvas.width}x{canvas.height}"


def described(one, number):
    """The traits of a person as sentences. One that says there is none is left out, as a model that reads "none" can draw it all the same."""
    names = [name for name in (g.TRAITS if number is None else group.TRAITS) if name in one and str(one[name]).strip().lower().rstrip(".") not in ("none", "no", "")]
    start = "The person" if number is None else f"Person {number}"
    return f"{start}:\n" + "\n".join(f"{name.replace('_', ' ').capitalize()}: {one[name]}." for name in names)


def examples(store, people, canvas):
    """A finished example for each person, side by side on the canvas, on clear."""
    page = Image.new("RGBA", (canvas.columns, canvas.rows))
    each = canvas.columns // people
    for n, number in enumerate(EXAMPLES[:people]):
        [file] = (store / "examples/pairs/trainer").glob(f"pair-{number}-*-sprite.png")
        sprite = Image.open(file).convert("RGBA")
        sprite = sprite.crop(sprite.getbbox())
        page.paste(sprite, (n * each + (each - sprite.width) // 2, canvas.rows - 2 - sprite.height), sprite)
    page = page.resize((page.width * canvas.block, page.height * canvas.block), Image.Resampling.NEAREST)
    picture = Image.new("RGBA", (canvas.width, canvas.height))
    picture.paste(page, ((canvas.width - page.width) // 2, (canvas.height - page.height) // 2))
    return picture


def ask_traits(out, photo_id, photo, people):
    call = start(out, "traits", photo_id, g.VISION_MODEL, g.MOST_PER_TRAITS_CALL)
    if call is None:
        return None
    status, data, seconds = g.ask_traits(photo) if people == 1 else group.ask_traits(photo, people)
    end(out, call, "traits", photo_id, g.VISION_MODEL, g.MOST_PER_TRAITS_CALL, status, seconds, g.find_cost(data))
    keep(out, "traits", photo_id, data)
    return g.read_traits(data) if people == 1 else group.read_traits(data, people)


# The two models

def keep(out, who, photo, data):
    path = out / "replies" / who / f"{photo}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    if who != "candidate" and isinstance(data, dict) and len(str(data.get("error"))) == 500:
        data = {"error": "a long text that isn't JSON"}  # generate.py cut it there, maybe in the middle of a key
    path.write_text(without_keys(json.dumps(data)))


def candidate_body(model, prompt, pictures, size):
    content = [*({"image": picture} for picture in pictures), {"text": prompt}]
    return {"model": model, "input": {"messages": [{"role": "user", "content": content}]},
            "parameters": {"size": size.replace("x", "*"), "prompt_extend": False}}


class TooLarge(requests.RequestException):
    pass


class Plain(requests.Session):
    """Goes to the address it is given and nowhere else, and takes no login of this machine along."""

    def __init__(self):
        super().__init__()
        self.auth = lambda request: request  # with one of its own, requests doesn't look for a login in ~/.netrc

    def get_redirect_target(self, _):
        """Without this, requests reads the whole body of a redirect before a limit counts it, even when it may not follow it."""


def read_all(most, method, url, **more):
    """The status and the bytes of an answer. Raises when that takes more seconds in all than this, or more than MOST_BYTES."""
    done = []

    def work():
        try:
            with Plain() as session, session.request(method, url, stream=True, timeout=most, allow_redirects=False, **more) as answer:
                data = bytearray()  # bytes would be copied for each part
                for part in answer.iter_content(1 << 16):
                    data += part
                    if len(data) > MOST_BYTES:
                        raise TooLarge
            done.append((answer.status_code, bytes(data)))
        except Exception as error:
            done.append(error)

    thread = threading.Thread(target=work, daemon=True)  # the timeout of requests is for each read, so the whole is timed from outside
    thread.start()
    thread.join(most)
    result = done[0] if done else requests.Timeout()
    if isinstance(result, Exception):
        raise result
    return result


def ask_candidate(body, most=TIMEOUT):
    """The reply's status, its JSON and the seconds it took."""
    began = time.time()
    try:
        status, answer = read_all(most, "post", os.environ["CANDIDATE_URL"], json=body, headers={"Authorization": f"Bearer {os.environ['CANDIDATE_KEY']}"})
        text = without_keys(answer.decode("utf-8", "replace"))  # before anything is cut or taken out of it
        try:
            data = json.loads(text)
        except (ValueError, RecursionError):  # no JSON, or nested too deeply to read
            data = {"error": text[:500]}
    except Exception as error:  # whatever it is, the call may be paid for, so it gets its end in the log
        status, data = 0, {"error": type(error).__name__}
    return status, data, round(time.time() - began, 1)


def picture_url(data):
    try:
        url = data["output"]["choices"][0]["message"]["content"][0]["image"]
    except (KeyError, IndexError, TypeError):
        return None
    return url if isinstance(url, str) and url.startswith("https://") else None


def download(url, most=TIMEOUT):
    """The picture's bytes, or None when it can't be had. The reply names the address, so any error is possible."""
    with contextlib.suppress(Exception):
        status, data = read_all(most, "get", url)
        return data if status == 200 else None


def draw_one(out, who, one, halt):
    """One paid drawing, unless it was made before."""
    path = out / "requests" / one["id"] / "request.json"
    if halt.is_set() or not path.exists():
        return
    sent = json.loads(path.read_text())
    model = CURRENT if who == "current" else os.environ.get("CANDIDATE_MODEL")  # start() stops without it
    most = g.most_for(CURRENT) if who == "current" else 0
    call = start(out, who, one["id"], model, most)
    if call is None:
        return
    cost = usage = None
    if who == "current":
        status, data, seconds = g.image_call(model, sent["prompt"], sent["pictures"], sent["size"])
        cost = g.find_cost(data)
        keep(out, who, one["id"], data)
    else:
        status, data, seconds = ask_candidate(candidate_body(model, sent["prompt"], sent["pictures"], sent["size"]))
        usage = data.get("usage") if isinstance(data, dict) else None
        keep(out, who, one["id"], data)  # it is paid for, so it is saved before the picture is fetched
        began = time.time()
        if status == 200 and (url := picture_url(data)) and (picture := download(url)):  # at once, because the address stops working
            (out / "replies" / who / f"{one['id']}.picture").write_bytes(picture)
        seconds = round(seconds + time.time() - began, 1)
    end(out, call, who, one["id"], model, most, status, seconds, cost, usage)
    if status in STOPS:
        halt.set()
        raise Stop(f"STOPPED: the {who} model answered {status}. Nothing more is sent")


def replay(out, who, one):
    """The raw picture out of a saved reply or drawing. It calls nothing."""
    raw, saved = out / "raw" / who / f"{one['id']}.png", one.get("saved")
    reply = out / "replies" / who / f"{one['id']}.json"
    picture = None
    if who == "current" and saved:
        picture = Image.open(out / saved["raw"]).convert("RGB")
    elif who == "current" and reply.exists():
        picture = g.picture_in(json.loads(reply.read_text()))
    elif who == "candidate" and reply.with_suffix(".picture").exists():
        picture = opened(reply.with_suffix(".picture").read_bytes())
    if picture:
        raw.parent.mkdir(parents=True, exist_ok=True)
        picture.save(raw)
    return bool(picture)


def opened(data):
    """The picture in a download, or None for what the finish step wouldn't read either."""
    with contextlib.suppress(Exception):  # Pillow raises many types on a bad file
        picture = Image.open(io.BytesIO(data), formats=FORMATS)
        if picture.width * picture.height <= MOST_PIXELS and max(picture.size) <= MOST_SIDE:
            return picture.convert("RGB")


def draw(out, who, only=None, free=False):
    listed = photos(out, only)
    if not free:
        halt = threading.Event()
        with ThreadPoolExecutor(AT_ONCE) as pool:
            calls = [pool.submit(draw_one, out, who, one, halt) for one in listed if not (who == "current" and "saved" in one)]
        stopped = [error for call in calls if (error := call.exception())]
    drawn = sum([replay(out, who, one) for one in listed])
    print(f"{who}: {drawn} of {len(listed)} drawings are here")
    if not free and stopped:
        raise stopped[0]


# The checks made by script

def grid(raw, people=1):
    """How much of a raw picture is on a grid: the share of flat blocks, and how well the edges repeat at the block's size."""
    rgb = np.asarray(raw.convert("RGB"))
    labels, order, _, _ = figures(rgb, people)
    mask = np.isin(labels, order)
    if not mask.any():
        return 0.0, 0.0
    ys, xs = np.where(mask)
    box = np.s_[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    rgb, mask = rgb[box], mask[box]
    try:
        size = snap.block_size(rgb, mask)
        rows, columns = snap.bend(rgb, mask, *snap.free_lines(rgb, mask), quick=True)
        cells = snap.own_colors(rgb, mask, rows, columns)
    except (ValueError, IndexError):  # no edges to measure
        return 0.0, 0.0
    rows, columns = snap.per_block(rows, columns)
    flat = []
    for r, c in np.argwhere(cells[..., 3] > 0):
        block = snap.centre(*rows[c, r:r + 2]), snap.centre(*columns[r, c:c + 2])
        pixels = rgb[block][mask[block]].astype(int)
        flat.append((np.abs(pixels - cells[r, c, :3]).max(axis=1) <= SAME).mean() >= 0.9)
    repeats = np.mean([snap.regular(snap.edges(rgb, mask, axis), size) for axis in (0, 1)])
    return round(float(np.mean(flat)), 3), round(float(repeats), 3)


def count(raw, sprite, people):
    """How many figures a drawing shows, and the sides of the picture that cut one off. One person is counted in separate pieces.
    People in a group touch, so they are counted by their faces, on the finished sprite."""
    labels, order, _, _ = figures(np.asarray(raw.convert("RGB")), people)
    if not len(order):
        return 0, []
    sizes = [(labels == number).sum() for number in order]
    pieces = [number for number, size in zip(order, sizes) if size >= EXTRA * sizes[0]]
    found = len(pieces) if people == 1 else faces(crop(np.asarray(sprite.convert("RGBA"))), people)
    return found, touched(np.isin(labels, pieces))


def faces(sprite, people):
    """The faces in the upper third of a group. Lower down two hands or a belt can look like one, and a face is found twice when its
    glasses are taken for another. The surest comes first, and one in its columns within a head's height is the same."""
    kept = []
    for face in find_faces(sprite, 2 * people + 2):
        top, middle = face.rows.start, (face.columns.start + face.columns.stop) / 2
        if top < len(sprite) / 3 and not any(one.columns.start <= middle < one.columns.stop and abs(one.rows.start - top) < HEAD for one in kept):
            kept.append(face)
    return len(kept)


def check(out, who, one):
    """The site's finish step on one raw picture, and what the script says of it."""
    raw = out / "raw" / who / f"{one['id']}.png"
    row = {"photo": one["id"], "who": who, "people": one["people"], "drawn": raw.exists(), "problem": None, "flat": 0, "repeats": 0, "found": 0, "cut": [], "grid": False, "count": False}
    if not raw.exists():
        return row | {"problem": "no picture"}
    picture = Image.open(raw)
    flat, repeats = grid(picture, one["people"])
    row |= {"flat": flat, "repeats": repeats}
    try:
        made = finish(raw.read_bytes(), "trainer", one["people"])
    except (Refused, ValueError) as why:
        return row | {"problem": f"the finish step refused it: {why}"}
    path = out / "sprites" / who / raw.name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(made.sprite)
    found, cut = count(picture, Image.open(path), one["people"])
    return row | {"problem": made.problem, "found": found, "cut": cut, "grid": flat >= FLAT and repeats >= REPEATS, "count": found == one["people"]}


# The hidden-name sheet

ACROSS, TALL, PER_SHEET = 3, 420, 6


def tile(path, box):
    """A sprite enlarged by whole pixels, on grey, or the words "no sprite"."""
    page = Image.new("RGB", box, (150, 155, 160))
    if not path.exists():
        ImageDraw.Draw(page).text((20, box[1] // 2), "no sprite", fill="black", font=ImageFont.load_default(18))
        return page
    sprite = Image.open(path).convert("RGBA")
    sprite = sprite.crop(sprite.getbbox())
    times = max(1, min(box[0] // sprite.width, box[1] // sprite.height))
    sprite = sprite.resize((sprite.width * times, sprite.height * times), Image.Resampling.NEAREST)
    page.paste(sprite, ((box[0] - sprite.width) // 2, box[1] - sprite.height), sprite)
    return page


def sheet(out):
    listed = photos(out)
    with ProcessPoolExecutor(4) as pool:
        rows = list(pool.map(check, *zip(*((out, who, one) for one in listed for who in WHO))))
    (out / "checks.json").write_text(json.dumps(rows, indent=1))
    path = out / "key.json"
    if not path.exists():  # a second sheet keeps the order the verdicts were given in
        path.write_text(json.dumps({one["id"]: random.SystemRandom().choice([WHO, WHO[::-1]]) for one in listed}))
    key, font = json.loads(path.read_text()), ImageFont.load_default(20)
    pages = []
    for at in range(0, len(listed), PER_SHEET):
        part = listed[at:at + PER_SHEET]
        page = Image.new("RGB", (ACROSS * 1000, -(-len(part) // ACROSS) * (TALL + 40)), "white")
        for n, one in enumerate(part):
            left, top = n % ACROSS * 1000, n // ACROSS * (TALL + 40)
            pen = ImageDraw.Draw(page)
            pen.text((left + 8, top + 8), f"{at + n + 1}. {one['id']}", fill="black", font=font)
            photo = ImageOps.contain(ImageOps.exif_transpose(Image.open(out / one["photo"])).convert("RGB"), (300, TALL))
            page.paste(photo, (left + 5, top + 40))
            for letter, who, x in zip("AB", key[one["id"]], (310, 655)):
                page.paste(tile(out / "sprites" / who / f"{one['id']}.png", (335, TALL)), (left + x, top + 40))
                pen.text((left + x + 8, top + 44), letter, fill="black", font=font)
        pages.append(page)
        page.save(out / f"sheet-{len(pages)}.png")
    whole = Image.new("RGB", (pages[0].width, sum(page.height for page in pages)), "white")
    for n, page in enumerate(pages):
        whole.paste(page, (0, sum(one.height for one in pages[:n])))
    whole.save(out / "sheet.png")
    print(f"{len(pages)} sheets and sheet.png. Write verdicts.json before you open key.json")


# The results

def judged(out):
    """The verdicts, only when every photo has one."""
    path = out / "verdicts.json"
    verdicts, listed = json.loads(path.read_text()) if path.exists() else {}, photos(out)
    wrong = [one["id"] for one in listed if not good_verdict(verdicts.get(one["id"]))]
    if wrong:
        raise Stop(f"The key stays closed: no whole verdict yet for {', '.join(wrong)}")
    return verdicts


def good_verdict(one):
    return isinstance(one, dict) and one.get("better") in ("A", "B", "equal") and all(isinstance(one.get(x), list) and set(one[x]) <= set(KEPT) for x in "AB")


def passes(usable, equal_or_better, number, fewer):
    """The pass rule of the issue. fewer is how many usable sprites the candidate may have less: 2 of 30, or 1 of 10."""
    return usable["candidate"] >= usable["current"] - fewer and equal_or_better >= EQUAL_OR_BETTER * number


def results(out):
    """A row for each photo, with the names in place of A and B."""
    verdicts = judged(out)
    key = json.loads((out / "key.json").read_text())
    checks = {(row["photo"], row["who"]): row for row in json.loads((out / "checks.json").read_text())}
    ends = {(row["photo"], row["who"]): row for row in log(out) if row["event"] == "end"}
    rows = []
    for one in photos(out):
        said, letters = verdicts[one["id"]], dict(zip(key[one["id"]], "AB"))
        better = "equal" if said["better"] == "equal" else key[one["id"]]["AB".index(said["better"])]
        row = {"photo": one["id"], "people": one["people"], "better": better}
        for who in WHO:
            seen, lost, call = checks[one["id"], who], said[letters[who]], ends.get((one["id"], who), {})
            by_eye = said.get(f"{letters[who]} people") if one["people"] > 1 else None
            right = (seen["count"] if by_eye is None else seen["drawn"] and by_eye == one["people"]) and not seen["cut"]
            call = one["saved"] if who == "current" and "saved" in one else call
            row |= {f"{who} usable": bool(seen["grid"] and right and not lost), f"{who} grid": seen["grid"], f"{who} count": right,
                    f"{who} counted": f"{by_eye} by eye, {seen['found']} by script" if by_eye not in (None, seen["found"]) else seen["found"],
                    f"{who} lost": " ".join(lost), f"{who} drawn": seen["drawn"], f"{who} seconds": call.get("seconds"), f"{who} usd": call.get("cost"),
                    f"{who} pictures in": (call.get("usage") or {}).get("input_image_count"), f"{who} pictures out": (call.get("usage") or {}).get("output_image_count")}
        rows.append(row)
    return rows


def credits_each(used, each_out, sent, returned):
    """Credits of one picture going in, from what the plan says the run used."""
    return (used - each_out * returned) / sent


def table(out, fewer=2, used=None, each_out=None):
    rows = results(out)
    with (out / "results.csv").open("w", newline="") as file:
        writer = csv.DictWriter(file, list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    usable = {who: sum(row[f"{who} usable"] for row in rows) for who in WHO}
    kept_up = sum(row["better"] in ("equal", "candidate") for row in rows)
    lines = ["| | Current | Candidate |", "| --- | --- | --- |",
             f"| Usable of {len(rows)} | {usable['current']} | {usable['candidate']} |"]
    for name, of in (("On a clean grid", "grid"), ("Right number of whole figures", "count"), ("Drawn", "drawn")):
        lines.append(f"| {name} | " + " | ".join(str(sum(row[f"{who} {of}"] for row in rows)) for who in WHO) + " |")
    lines.append("| All traits kept, by eye | " + " | ".join(str(sum(row[f"{who} drawn"] and not row[f"{who} lost"] for row in rows)) for who in WHO) + " |")
    lines.append(f"| Judged better, names hidden | {sum(row['better'] == 'current' for row in rows)} | {sum(row['better'] == 'candidate' for row in rows)} |")
    seconds = {who: [row[f"{who} seconds"] for row in rows if row[f"{who} seconds"] and row[f"{who} drawn"]] for who in WHO}
    lines.append("| Seconds per sprite, median (slowest) | " + " | ".join(f"{np.median(seconds[who]):.1f} ({max(seconds[who]):.1f})" if seconds[who] else "none" for who in WHO) + " |")
    dollars = [row["current usd"] for row in rows if row["current usd"]]
    sent, returned = (sum(row[f"candidate pictures {way}"] or 0 for row in rows) for way in ("in", "out"))
    cost = "not read yet" if used is None else f"{used / max(1, returned):.2f} credits"
    lines.append(f"| Cost per sprite | ${np.mean(dollars) if dollars else 0:.4f} | {cost} |")
    lines += ["", f"Equal or better: {kept_up} of {len(rows)}, {kept_up / len(rows):.0%}.",
              f"The candidate {'passes' if passes(usable, kept_up, len(rows), fewer) else 'fails'} the rule.",
              f"The candidate took {sent} pictures and returned {returned}."]
    if used is not None and each_out is not None and sent:
        lines.append(f"One picture going in cost {credits_each(used, each_out, sent, returned):.2f} credits, with {each_out} for one coming out.")
    lines += ["", "| Photo | People | Better | Current | Candidate |", "| --- | --- | --- | --- | --- |"]
    for row in rows:
        lines.append(f"| {row['photo']} | {row['people']} | {row['better']} | " + " | ".join(why(row, who) for who in WHO) + " |")
    overruled = [f"{row['photo']}, {who}: {row[f'{who} counted']}" for row in rows for who in WHO if "by eye" in str(row[f"{who} counted"])]
    lines += ["", "People counted by eye against the script: " + ("; ".join(overruled) or "none") + "."]
    (out / "results.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))


def why(row, who):
    if row[f"{who} usable"]:
        return "usable"
    if not row[f"{who} drawn"]:
        return "no picture"
    faults = [name for name, fault in (("grid", not row[f"{who} grid"]), ("count", not row[f"{who} count"])) if fault]
    return "not usable: " + ", ".join(faults + row[f"{who} lost"].split())


# Self-test

KEY = "a-secret-key"


def drawing(*lefts, size=(1024, 1024)):
    """A crisp drawing in blocks of 12 pixels, with a person at each of these places."""
    cells, solid = trainer_figure(76)
    page = Image.new("RGB", size, g.MAGENTA)
    shape = solid.shape[1] * 12, solid.shape[0] * 12
    for left in lefts:
        page.paste(Image.fromarray(cells).resize(shape, 0), (left, 60), Image.fromarray(solid).resize(shape, 0))
    return page


class Fake:
    """Stands in for both providers. It keeps what was sent, and how many calls ran at once."""

    def __init__(self, status=200, traits=None):
        self.status, self.traits = status, traits
        self.sent, self.running, self.most, self.lock = [], 0, 0, threading.Lock()

    def post(self, url, json=None, headers=None, **_):
        with self.lock:
            self.sent.append((url, json, headers))
            self.running += 1
            self.most = max(self.most, self.running)
        time.sleep(0.05)
        with self.lock:
            self.running -= 1
        if "messages" in json:
            return self.answer(200, {"gateway": {"cost": "0.0006"}, "choices": [{"message": {"content": self.traits}, "finish_reason": "stop"}]})
        if self.status == 400:  # no JSON, and a key where a long text is cut
            return self.answer(400, None, b"x" * 485 + headers["Authorization"].encode())
        if "input" in json:
            if self.status != 200:
                return self.answer(self.status, {"message": f"no: {headers['Authorization']}"})
            return self.answer(200, {"output": {"choices": [{"message": {"content": [{"image": "https://pictures.test/1"}]}}]},
                                     "usage": {"input_image_count": 3, "output_image_count": 1, "asked_with": headers["Authorization"]}})
        return self.answer(200, {"gateway": {"cost": "0.0741"}, "data": [{"b64_json": base64.b64encode(g.png_bytes(drawing(300))).decode()}]})

    def get(self, url, **more):
        assert url == "https://pictures.test/1" and "headers" not in more and more["allow_redirects"] is False, "the download can go elsewhere, or takes the key along"
        return self.answer(200, None, g.png_bytes(drawing(300)))

    @staticmethod
    def answer(status, data, content=b""):
        answer = requests.Response()
        answer.status_code = status
        answer.raw = io.BytesIO(content or json.dumps(data).encode())
        return answer


@contextlib.contextmanager
def faked(**how):
    fake, real, env = Fake(**how), (requests.post, requests.get, Plain.request), dict(os.environ)
    requests.post, requests.get = fake.post, fake.get
    Plain.request = lambda _, method, url, **more: getattr(requests, method)(url, **more)
    os.environ |= {"CANDIDATE_KEY": KEY, "CANDIDATE_URL": "https://candidate.test/draw", "CANDIDATE_MODEL": "the-candidate", "AI_GATEWAY_TOKEN": "another-" + KEY}
    said = io.StringIO()
    try:
        with contextlib.redirect_stdout(said):
            yield fake
    finally:
        requests.post, requests.get, Plain.request = real
        os.environ.clear()
        os.environ |= env
    assert KEY not in said.getvalue(), "a key was printed"


def stops(work, word):
    try:
        work()
    except Stop as why:
        assert word in str(why), why
    else:
        raise AssertionError(f"it didn't stop: {word}")


def folder_for(tmp, number):
    """A run with this many photos, the first of which has a saved drawing."""
    out, store = tmp / "run", tmp / "store"
    for folder in (out, store / "examples/pairs/trainer", store / "style/mannequins-v2"):
        folder.mkdir(parents=True)
    for n in range(1, 7):
        Image.new("RGB", (64, 96), (n * 30, 90, 90)).save(store / f"examples/pairs/trainer/pair-0{n}-x-photo.jpg")
        Image.new("RGBA", (80, 80), (0, 0, n * 30, 255)).save(store / f"examples/pairs/trainer/pair-0{n}-x-sprite.png")
    Image.new("RGBA", (80, 80), (90, 90, 90, 255)).save(store / "style/mannequins-v2" / g.MANNEQUIN["trainer"])
    Image.new("RGB", (60, 90), (200, 30, 30)).save(out / "photo.jpg")
    drawing(300).save(out / "saved.png")
    traits = dict.fromkeys(g.TRAITS, "red") | {"pink_or_purple_clothing": False}
    (out / "traits.json").write_text(json.dumps(traits))
    listed = [{"id": f"p{n}", "photo": "photo.jpg", "people": 1} for n in range(number)]
    listed[0]["saved"] = {"traits": "traits.json", "raw": "saved.png", "cost": 0.07, "seconds": 17.0}
    (out / "photos.json").write_text(json.dumps(listed))
    return out, store, json.dumps(traits)


def lost(reply, error, saved, *_, **__):
    saved.append(reply.exists())
    raise error


class Bad(BaseHTTPRequestHandler):
    """/slow sends its headers a byte at a time, for five seconds. Any other path sends 100 MB, /moved and /odd with an address to go to."""
    asked, sent = {}, 0

    def do_GET(self):
        Bad.asked = dict(self.headers)
        self.rfile.read(int(self.headers.get("Content-Length", 0)))
        with contextlib.suppress(OSError):
            self.wfile.write({"/slow": b"HTTP/1.0 200 OK\r\nX: ", "/moved": b"HTTP/1.0 302 Found\r\nLocation: /large\r\n\r\n",
                              "/odd": b"HTTP/1.0 302 Found\r\nLocation: http://[\r\n\r\n"}.get(self.path, b"HTTP/1.0 200 OK\r\n\r\n"))
            for sent in range(1, 101):
                self.wfile.write(b"x" if self.path == "/slow" else b"x" * 1_000_000)
                Bad.sent = max(Bad.sent, sent if self.path != "/slow" else 0)  # of the longest answer, as two can run at once
                time.sleep(0.05 if self.path == "/slow" else 0)

    do_POST = do_GET

    def log_message(self, *_):
        pass


def no_key(out):
    for path in out.rglob("*"):
        assert not path.is_file() or not any(start in path.read_bytes() for start in (KEY[:8].encode(), b"another-")), ("a key was written", path)


def calls_test():
    with tempfile.TemporaryDirectory() as tmp:
        out, store, traits = folder_for(Path(tmp), 8)
        with faked(traits=traits) as fake:
            prepare(out, store)
            assert len(fake.sent) == 7, "a photo with saved traits was asked about again, or a new one wasn't"
            fake.sent.clear()
            draw(out, "current")
            assert len(fake.sent) == 7, "a saved drawing was paid for again"
            current = {sent["prompt"]: [picture["image_url"] for picture in sent["images"]] for _, sent, _ in fake.sent}
            fake.sent.clear()
            fake.most = 0
            draw(out, "candidate")
            assert len(fake.sent) == 8 and 1 < fake.most <= 3, ("calls at once", fake.most)
            for url, sent, headers in fake.sent:
                *pictures, words = sent["input"]["messages"][0]["content"]
                assert url == "https://candidate.test/draw" and headers == {"Authorization": f"Bearer {KEY}"} and sent["model"] == "the-candidate"
                assert sent["parameters"] == {"size": "1024*1024", "prompt_extend": False}, sent["parameters"]
                assert [picture["image"] for picture in pictures] == current[words["text"]], "the models got other pictures"

            # Nothing is paid for twice, and a replay calls nothing.
            fake.sent.clear()
            raw = out / "raw/candidate/p3.png"
            before = raw.read_bytes()
            raw.unlink()
            draw(out, "candidate", free=True)
            assert not fake.sent and raw.read_bytes() == before, "a replay isn't the same picture"
            draw(out, "candidate")
            draw(out, "current")
            assert not fake.sent, "a drawing was paid for twice"
        no_key(out)
        rows = log(out)
        assert abs(spent(rows) - 7 * 0.0747) < 1e-9, spent(rows)
        assert abs(spent([row for row in rows if row["event"] == "start"]) - 7 * 0.105) < 1e-9, "a call without an end doesn't count at the most it could cost"

        # The limits
        for who, model, most, start_rows, word in (("candidate", "x", 0, [{"event": "start", "call": n, "who": "candidate", "photo": f"q{n}", "most": 0} for n in range(MOST_CALLS)], "35 calls"),
                                                   ("current", CURRENT, 0.1, [{"event": "start", "call": 0, "who": "current", "photo": "q", "most": 2.41}], "$2.50")):
            (out / "calls.jsonl").write_text("".join(json.dumps(row) + "\n" for row in start_rows))
            stops(lambda: start(out, who, "new", model, most), word)

        # A refused key ends the run, and is written nowhere. A picture that is refused is no reason to stop, or to ask again.
        for status, stopped in ((401, True), (403, True), (429, True), (400, False)):
            (out / "calls.jsonl").unlink()
            with faked(status=status, traits=traits) as fake:
                if stopped:
                    stops(lambda: draw(out, "candidate"), str(status))
                    assert len(fake.sent) <= 3, f"{len(fake.sent)} calls after a {status}"
                else:
                    draw(out, "candidate")
                    draw(out, "candidate")
                    assert len(fake.sent) == 8, "a refused photo was sent again"
            no_key(out)
        with faked(status=400):
            draw(out, "current")
        no_key(out)
        # Without a setting, no call is made or counted.
        (out / "calls.jsonl").unlink(missing_ok=True)
        with faked() as fake:
            del os.environ["CANDIDATE_KEY"], os.environ["AI_GATEWAY_TOKEN"]
            stops(lambda: draw(out, "candidate"), "CANDIDATE_KEY")
            stops(lambda: draw(out, "current"), "AI_GATEWAY_TOKEN")
            stops(lambda: ask_traits(out, "new", None, 1), "AI_GATEWAY_TOKEN")
            assert not fake.sent and not log(out), "a call without a key"
        (out / "calls.jsonl").touch()

        # A picture that can't be fetched: the paid reply is kept, and the call has its end.
        for error in (requests.ConnectionError, UnicodeError):
            for path in (out / "calls.jsonl", *(out / "replies/candidate").iterdir()):
                path.unlink()
            saved = []  # looked at after the run, as download() takes any error for a failed one
            with faked():
                requests.get = functools.partial(lost, out / "replies/candidate/p1.json", error, saved)
                draw(out, "candidate", "p1")
            assert saved == [True], "the picture is fetched before the paid reply is saved"
            assert [row.get("status") for row in log(out)] == [None, 200], log(out)
        with faked():
            requests.post = lambda *_, **__: Fake.answer(200, None, b"[" * 200_000)
            assert ask_candidate({})[:2] == (200, {"error": "[" * 500}), "a reply that is nested too deeply is lost"

        # Against a real server: a login stored on this machine stays here, and an answer that is slow or too large ends as a failed call.
        server, stored = ThreadingHTTPServer(("127.0.0.1", 0), Bad), dict(os.environ)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        (Path(tmp) / "netrc").write_text("default login somebody password something\n")
        os.environ |= {"NETRC": str(Path(tmp) / "netrc"), "CANDIDATE_KEY": KEY}
        for path, most, error in (("slow", 0.3, "Timeout"), ("large", 20, "TooLarge"), ("moved", 20, "TooLarge"), ("odd", 20, "TooLarge")):
            os.environ["CANDIDATE_URL"] = url = f"http://127.0.0.1:{server.server_port}/{path}"
            began = time.time()
            assert download(url, most) is None and time.time() - began < 3, f"the download has no end: {path}"
            assert Bad.asked and "Authorization" not in Bad.asked, "a stored login went to the host of the picture"
            began = time.time()
            assert ask_candidate({}, most)[:2] == (0, {"error": error}) and time.time() - began < 3, f"the call has no end: {path}"
            assert Bad.sent < 60, f"{Bad.sent} MB were read: {path}"
        server.shutdown()
        os.environ["HTTPS_PROXY"] = "http://127.0.0.1:9"
        with Plain() as session:
            assert session.merge_environment_settings("https://a.test", {}, None, None, None)["proxies"], "the proxy of this machine is passed by"
        os.environ.clear()
        os.environ |= stored
        assert "isn't JSON" in (out / "replies/current/p1.json").read_text(), "the gateway's error wasn't saved"


def checks_test():
    file = io.BytesIO()
    Image.new("RGB", (9, 9)).save(file, "GIF")
    assert opened(g.png_bytes(Image.new("RGB", (9, 9)))) and not any(map(opened, (b"no picture", file.getvalue(), g.png_bytes(Image.new("RGB", (MOST_SIDE + 1, 1))))))
    crisp = drawing(300)
    flat, repeats = grid(crisp)
    assert flat >= FLAT and repeats >= REPEATS, (flat, repeats)
    rng = np.random.default_rng(3)
    painted = np.asarray(crisp.filter(ImageFilter.GaussianBlur(9))).astype(int) + rng.normal(0, 9, (1024, 1024, 1)).astype(int)
    for name, bad in (("blurred", crisp.filter(ImageFilter.GaussianBlur(5))), ("painted", Image.fromarray(painted.clip(0, 255).astype(np.uint8))), ("empty", Image.new("RGB", (64, 64), g.MAGENTA))):
        flat, repeats = grid(bad)
        assert flat < FLAT or repeats < REPEATS, (name, flat, repeats)
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp)
        (out / "raw/current").mkdir(parents=True)
        wide = (1536, 1024)
        for name, picture, people, count_ok, cut in (("one", crisp, 1, True, False), ("twice", drawing(60, 560), 1, False, False), ("low", crisp.transform(crisp.size, Image.Transform.AFFINE, (1, 0, 0, 0, 1, -200), fillcolor=g.MAGENTA), 1, True, True),
                                                     ("two", drawing(200, 900, size=wide), 2, True, False), ("alone", drawing(600, size=wide), 2, False, False)):
            picture.save(out / f"raw/current/{name}.png")
            seen = check(out, "current", {"id": name, "people": people})
            assert (seen["count"], bool(seen["cut"])) == (count_ok, cut) and seen["grid"], (name, seen)
        crisp.filter(ImageFilter.GaussianBlur(5)).save(out / "raw/current/blurred.png")
        assert not check(out, "current", {"id": "blurred", "people": 1})["grid"], "a blurred picture passes for pixel art"
        assert check(out, "current", {"id": "none", "people": 1})["problem"] == "no picture"


def table_test():
    with tempfile.TemporaryDirectory() as tmp:
        out, _, _ = folder_for(Path(tmp), 4)
        for who in WHO:
            (out / "raw" / who).mkdir(parents=True)
            for n in range(3 if who == "candidate" else 4):  # the candidate drew no p3
                drawing(300).save(out / "raw" / who / f"p{n}.png")
        with contextlib.redirect_stdout(io.StringIO()):
            sheet(out)
            key = (out / "key.json").read_text()
            sheet(out)
        assert (out / "key.json").read_text() == key and (out / "sheet.png").exists(), "a second sheet has another order"
        listed = json.loads((out / "photos.json").read_text())
        listed[2]["people"] = 2  # one person is drawn, and the eye says two
        (out / "photos.json").write_text(json.dumps(listed))
        good = {"better": "equal", "A": [], "B": []}
        for verdicts in ({}, {f"p{n}": good for n in range(3)}, {f"p{n}": good | {"A": ["nose"]} for n in range(4)}, {f"p{n}": good | {"better": "C"} for n in range(4)}):
            (out / "verdicts.json").write_text(json.dumps(verdicts))
            stops(lambda: results(out), "stays closed")

        checks = json.loads((out / "checks.json").read_text())
        next(row for row in checks if (row["photo"], row["who"]) == ("p2", "current"))["cut"] = ["bottom"]
        (out / "checks.json").write_text(json.dumps(checks))

        # What was said of a letter goes to the model behind it.
        order = {"p0": WHO, "p1": WHO[::-1], "p2": WHO[::-1], "p3": WHO}
        (out / "key.json").write_text(json.dumps(order))
        letter = {one: "AB"[names.index("candidate")] for one, names in order.items()}
        verdicts = {one: dict(good) for one in order}
        verdicts["p0"] |= {"better": letter["p0"]}
        verdicts["p1"] |= {letter["p1"]: ["hat"], "A people": 2, "B people": 2}  # one person is counted by the script alone
        verdicts["p2"] |= {"A people": 2, "B people": 2}
        (out / "verdicts.json").write_text(json.dumps(verdicts))
        rows = {row["photo"]: row for row in results(out)}
        assert rows["p0"]["better"] == "candidate" and rows["p1"]["candidate lost"] == "hat" and not rows["p1"]["current lost"]
        assert [rows[f"p{n}"]["candidate usable"] for n in range(4)] == [True, False, True, False], rows
        assert [rows[f"p{n}"]["current usable"] for n in range(4)] == [True, True, False, True], "a figure that is cut off counts as whole"
        with contextlib.redirect_stdout(io.StringIO()) as said:
            table(out)
        assert "| All traits kept, by eye | 4 | 2 |" in said.getvalue(), "a photo without a drawing counts as one that kept its traits"
        assert "p2, candidate: 2 by eye, 1 by script" in said.getvalue() and "p1, " not in said.getvalue()
        assert "| Usable of 4 | 3 | 2 |" in said.getvalue() and "| p3 | 1 | equal | usable | no picture |" in said.getvalue(), said.getvalue()
    # Both limits of the rule, on each side
    assert passes({"current": 28, "candidate": 26}, 18, 30, 2) and not passes({"current": 28, "candidate": 25}, 30, 30, 2) and not passes({"current": 20, "candidate": 30}, 17, 30, 2)
    assert passes({"current": 10, "candidate": 9}, 6, 10, 1) and not passes({"current": 10, "candidate": 8}, 10, 10, 1)
    assert credits_each(100, 16, 6, 4) == 6


def ways_test():
    with tempfile.TemporaryDirectory() as tmp:
        out, store, _ = folder_for(Path(tmp), 1)
        one = {"photo": "photo.jpg", "people": 1, "saved": {"traits": "traits.json", "raw": "saved.png", "cost": 0.07, "seconds": 17.0}}
        person = dict.fromkeys(group.TRAITS, "blue") | {"glasses": "None", "adult": True}
        (out / "two.json").write_text(json.dumps({"arrangement": "They hug.", "people": [person, person], "pink_or_purple_clothing": True}))
        two = {"photo": "photo.jpg", "people": 2, "saved": one["saved"] | {"traits": "two.json"}}
        (out / "photos.json").write_text(json.dumps([entry | {"id": f"{entry['people']}{way}", "way": way} for entry in (one, two) for way in WAYS]))
        with faked() as fake:
            prepare(out, store)
        assert not fake.sent, "a way asked for a trait list again"
        for people, sizes in ((1, {12: "1024x1024", 8: "672x672"}), (2, {12: "1536x1024", 8: "1024x672"})):
            for way, (_, block, example) in WAYS.items():
                sent = json.loads((out / f"requests/{people}{way}/request.json").read_text())
                assert sent["size"] == sizes[block] and len(sent["pictures"]) == 1 + example, (way, sent["size"])
                assert ("Image 2" in sent["prompt"]) == example and "{" not in sent["prompt"] and ("\nGlasses: " in sent["prompt"]) == (people == 1), sent["prompt"]
                assert ("#00FF00" in sent["prompt"]) == (people == 2)
                if example:
                    picture = Image.open(io.BytesIO(base64.b64decode(sent["pictures"][1].split(",")[1])))
                    assert "%dx%d" % picture.size == sent["size"] and picture.getpixel((0, 0)) == (g.GREEN if people == 2 else g.MAGENTA)


def self_test():
    refuses_repo(p, "--out")
    calls_test()
    ways_test()
    checks_test()
    table_test()
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--out", type=outside_repo)
    p.add_argument("--store", type=Path)
    p.add_argument("--step", choices=("prepare", "draw", "sheet", "table"))
    p.add_argument("--who", choices=WHO)
    p.add_argument("--only", help="the id of one photo")
    p.add_argument("--replay", action="store_true")
    p.add_argument("--credits", type=float, help="what the plan says the candidate's calls used")
    p.add_argument("--credits-out", type=float, help="what a call without a picture going in uses")
    p.add_argument("--self-test", action="store_true")
    p.add_argument("--calls", type=int, default=MOST_CALLS, choices=range(1, 61), metavar="1-60", help="the most calls to the candidate in this folder")
    p.add_argument("--fewer", type=int, default=2, help="usable sprites the candidate may have less than the current model")
    args = p.parse_args()
    limits["calls"] = args.calls
    if args.self_test:
        self_test()
    elif not args.out or not args.step or args.step == "prepare" and not args.store or args.step == "draw" and not args.who:
        p.error("--out and --step are required, with --store for prepare and --who for draw")
    else:
        try:
            if args.step == "prepare":
                prepare(args.out, args.store)
            elif args.step == "draw":
                draw(args.out, args.who, args.only, args.replay)
            elif args.step == "sheet":
                sheet(args.out)
            else:
                table(args.out, args.fewer, args.credits, args.credits_out)
        except Stop as stop:
            raise SystemExit(str(stop))
