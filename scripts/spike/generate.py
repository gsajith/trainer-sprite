# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "requests"]
# ///
"""Model spike: photo and examples -> trait list -> raw sprite images, through Vercel AI Gateway.

  AI_GATEWAY_TOKEN=... uv run generate.py --photos DIR --examples DIR --mannequins DIR --out DIR
      [--only-photo 02 --type trainer --tries 1]
  uv run generate.py --self-test
      checks the spend limit, the skipping of paid calls and the request body, offline

--photos and --out must lie outside any git repo, so nothing in them can be committed.

--examples holds pairs/<type>/pair-NN-name-photo.jpg and -sprite.png, matched by number.
--mannequins holds the grey figures named in MANNEQUIN, which show the height, head and block size.

Writes DIR/raw/*.png and one line per call to DIR/calls.jsonl. A call that already has a
successful line is skipped, so a stopped run can be started again without paying twice. Each call is
also written to DIR/started.jsonl before it is sent: one with no result there, because the run was
killed, counts against the limit at the most it could cost. Don't run two at once on one --out.

Each model first gets one call. When the rest of the plan would pass the limit at the price that
call was billed, the run stops there. An image model with no known price after three calls that may
have cost something is stopped, and the other image models carry on. The trait-list model isn't: it
gets one call per photo either way. A call that is billed more than was held for it prints OVER THE HOLD
and ends the run with exit 1, after the calls already sent. The next run holds that bill for each call to
that model. To halt a run from outside, put a file named HOLD in --out:
calls already sent finish, and no new one starts until the file is gone.
"""
import argparse, base64, contextlib, functools, io, json, math, os, re, struct, tempfile, threading, time, unicodedata, uuid, zlib
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests
from PIL import Image, ImageOps

from folders import outside_repo, refuses_repo

API = "https://ai-gateway.vercel.sh/v1"
VISION_MODEL = "google/gemini-3.1-flash-lite"
# Models under test, with the most one call could plausibly cost. That much is held back while a
# call is in flight, and charged when the gateway reports no cost for a call that may have run.
IMAGE_MODELS = {
    "bytedance/seedream-5.5": 0.05,
    "openai/gpt-image-2.6-flare": 0.17,
    "openai/gpt-image-2.6-sunburst": 0.10,  # $0.075 with all three pictures
    "minimax/minimax-h3-image": 0.10,
    "meta/muse-image-2.0": 0.02,
    "microsoft/mai-image-2.7": 0.10,
    "spacexai/grok-imagine-image-2.0": 0.10,
}
MOST_PER_TRAITS_CALL = 0.005
PROMPT_VERSION = {"trainer": "v5", "overworld": "v5"}
TRAITS_VERSION = "v3"
SIZE = "1024x1024"
STOP_USD = 2.00
PARALLEL = 4  # calls at once per model
UNPRICED = 3  # calls to try for a model's price before it is stopped
TIMEOUT = 400  # seconds to wait for one call
# What the photo's trait list may hold. Words inside a photo can steer the model that reads it, and its answers go
# into the image prompt. Of 92 real lists the longest had 517 characters, and the longest trait 104.
TRAITS = ("hair", "headwear", "glasses", "facial_hair", "skin_tone", "top", "bottoms", "shoes", "carried_or_worn_item")
LONGEST_TRAIT = 200  # characters
TOKENS_EACH = 0.3  # tokens a value may take for each character it may have. Plain English takes fewer
AS_PHOTO = "as in image 1"  # stands for a value with nothing in it that plain() keeps
SIGNS = str.maketrans("\u2044\u2010\u2011\u2012\u2013\u2014\u2212\u2018\u2019\u201c\u201d", "/------''\"\"")  # a fraction's slash, dashes, a minus and quotes
LONGEST_REPLY = 1000  # tokens
# The before and after pairs each call gets, by sheet row. Trainer pairs 01, 03 and 05 show a symbol.
PAIRS = {"trainer": (("02",), ("04",), ("06",)), "overworld": (("01", "02"), ("03", "04"), ("05", "06"))}
# Width a photo is cropped to and height of a row, in sprite pixels. The height is the sprite's canvas.
PAIR_CELL = {"trainer": (48, 80), "overworld": (16, 32)}
BLOCK = {"trainer": 12, "overworld": 32}  # the size of one sprite pixel the prompt asks for
MANNEQUIN = {"trainer": "trainer-3A.png", "overworld": "overworld-1A.png"}
# How many times each model's example sprites are enlarged. GPT Image takes 1,536 patches of 32 pixels
# before it shrinks a picture, and Muse about 10,000 of 16. Their token counts show these sheets arrive
# whole. The others don't report enough to tell, so they get a sheet with blocks near the asked size.
SCALE = {
    ("trainer", "bytedance/seedream-5.5"): 12,
    ("trainer", "openai/gpt-image-2.6-flare"): 7,
    ("trainer", "openai/gpt-image-2.6-sunburst"): 7,
    ("trainer", "minimax/minimax-h3-image"): 12,
    ("trainer", "meta/muse-image-2.0"): 8,
    ("trainer", "microsoft/mai-image-2.7"): 12,
    ("trainer", "spacexai/grok-imagine-image-2.0"): 12,
    ("overworld", "bytedance/seedream-5.5"): 22,
    ("overworld", "openai/gpt-image-2.6-flare"): 13,
    ("overworld", "openai/gpt-image-2.6-sunburst"): 13,
    ("overworld", "minimax/minimax-h3-image"): 22,
    ("overworld", "meta/muse-image-2.0"): 16,
    ("overworld", "microsoft/mai-image-2.7"): 22,
    ("overworld", "spacexai/grok-imagine-image-2.0"): 22,
}
MAGENTA, GREEN = (255, 0, 255), (0, 255, 0)
HERE = Path(__file__).parent

lock = threading.Lock()
calls = []
held = {}  # dollars held back for calls in flight
over = []  # what charge() printed about each bill over its hold. A script that pays exits 1 when there is one


def most_for(model):
    """The most one call could cost. A model no longer listed counts as the dearest one."""
    return MOST_PER_TRAITS_CALL if model == VISION_MODEL else IMAGE_MODELS.get(model, max(IMAGE_MODELS.values()))


def billed(model):
    """The most one call to this model was billed so far, or None."""
    return max((c["cost_usd"] for c in calls if c["model"] == model and c["cost_usd"]), default=None)


def most_held(call):
    # Lines from before the held amount was logged have no "most".
    return call.get("most", most_for(call["model"]))


def charge(call):
    """What a call that just ended counts as in dollars. Says so when it was billed more than was held for it."""
    if (call["cost_usd"] or 0) > most_held(call):
        line = f"OVER THE HOLD: {call['model']} billed ${call['cost_usd']}, held ${most_held(call)}"
        over.append(line)
        print(line, flush=True)
    return counted(call)


def counted(call):
    """What a call counts as in dollars, one from the log too."""
    if call["cost_usd"]:  # a cost of 0 is not believed
        return call["cost_usd"]
    # A 408 or 499 is a timeout, so the model may have drawn the picture.
    refused = isinstance(call["status"], int) and 400 <= call["status"] < 500 and call["status"] not in (408, 499)
    return 0 if refused else most_held(call)


def spent():
    return sum(map(counted, calls))


def key_of(call):
    return call["photo"], call["type"], call["model"], call["try"]


def stop_if_over():
    if over:
        raise SystemExit(f"{over[0]}. No more calls in this run. The most for this model is too low in the code. The next run holds what was billed.")


def hold(key, again=False):
    """Set aside the most this call could cost and return an id for it. None means don't call:
    it could pass the limit, is already running, or has worked before (unless again is set).
    A file named HOLD in the run folder ends the run, and so does an earlier bill over its hold.
    """
    with lock:
        stop_if_over()
        if key in held or not again and any(key_of(c) == key and c["status"] == 200 for c in calls):
            return None
        if (args.out / "HOLD").exists():
            raise SystemExit(f"HOLD: {args.out / 'HOLD'} exists, so no more calls. Delete it and run again to go on.")
        # A model that billed more than its listed most is held at that bill from then on.
        most = max(most_for(key[2]), billed(key[2]) or 0)
        if not spent() + sum(held.values()) + most <= STOP_USD:  # so a total that isn't a number stops it too
            print("SPEND LIMIT, not calling", *key, flush=True)
            return None
        held[key] = most
        call = {"id": uuid.uuid4().hex, **dict(zip(("photo", "type", "model", "try"), key)), "most": most}
        with (args.out / "started.jsonl").open("a") as f:
            f.write(json.dumps(call) + "\n")
        return call["id"]


def read_log(name):
    log = args.out / name
    return [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []


def record(row):
    with lock:
        row["most"] = held.pop(key_of(row))
        calls.append(row)
        with (args.out / "calls.jsonl").open("a") as f:
            f.write(json.dumps(row) + "\n")
        print(f"{row['photo']} {row['type']:9} {row['model']:28} try {row['try']} "
              f"{row['status']} ${row['cost_usd']} {row['seconds']}s  total ${spent():.3f}", flush=True)
        charge(row)


def shrink(path):
    """What a browser would send: 1024 px on the long edge, no metadata."""
    im = Image.open(path).convert("RGB")
    im.info.clear()
    im.thumbnail((1024, 1024), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=92)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()


def png_bytes(im):
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


def png(im):
    return "data:image/png;base64," + base64.b64encode(png_bytes(im)).decode()


def on_key(im, key):
    """The picture as sent, with the key color where it is clear."""
    page = Image.new("RGB", im.size, key)
    page.paste(im, (0, 0), im)
    return png(page)


def pair_sheet(folder, kind, times):
    """Each pair side by side, the photo and then its sprite enlarged with square pixels, on clear."""
    (wide, tall), rows = PAIR_CELL[kind], PAIRS[kind]
    step, row = (wide + tall) * times, tall * times
    sheet = Image.new("RGBA", (len(rows[0]) * step, len(rows) * row))
    for down, numbers in enumerate(rows):
        for across, number in enumerate(numbers):
            [photo], [sprite] = (list(folder.glob(f"pair-{number}-*-{part}.*")) for part in ("photo", "sprite"))
            photo = ImageOps.fit(Image.open(photo).convert("RGB"), (wide * times, row), Image.Resampling.LANCZOS)
            sprite = Image.open(sprite).convert("RGBA").resize((row, row), Image.Resampling.NEAREST)
            sheet.paste(photo, (across * step, down * row))
            sheet.paste(sprite, (across * step + wide * times, down * row), sprite)
    return sheet


def mannequin(im, kind):
    """The grey figure in the picture we ask for, on clear: the same canvas and blocks."""
    im = im.convert("RGBA")
    im = im.resize((im.width * BLOCK[kind], im.height * BLOCK[kind]), Image.Resampling.NEAREST)
    side = int(SIZE.split("x")[0])
    picture = Image.new("RGBA", (side, side))
    picture.paste(im, ((side - im.width) // 2, (side - im.height) // 2), im)
    return picture


def key_for(traits):
    """The background color, one the clothes don't have."""
    return GREEN if traits["pink_or_purple_clothing"] else MAGENTA


def inputs(kind, model, photo, traits, sheet, grey):
    """What image_call sends for one photo: the prompt and the three pictures. The site and the local test flow both use this."""
    key = key_for(traits)
    return build_prompt(kind, traits, model), (photo, on_key(sheet, key), on_key(grey, key))


def find_cost(obj):
    """Metadata sits in different places per endpoint, so look for the gateway block anywhere.

    None when there is no usable number: counted() then takes the most the call could cost.
    """
    if isinstance(obj, dict):
        gw = obj.get("gateway")
        if isinstance(gw, dict) and "cost" in gw:
            try:
                cost = float(gw.get("gatewayCost") or gw["cost"])
            except (TypeError, ValueError):
                return None
            return cost if math.isfinite(cost) and cost >= 0 else None
        obj = list(obj.values())
    if isinstance(obj, list):
        for v in obj:
            if (cost := find_cost(v)) is not None:
                return cost
    return None


def post(path, body):
    start = time.time()
    headers = {"Authorization": f"Bearer {os.environ['AI_GATEWAY_TOKEN']}"}
    try:
        r = requests.post(API + path, headers=headers, json=body, timeout=TIMEOUT)
        status, data = r.status_code, r.json()
    except requests.JSONDecodeError:
        # Never the reply itself: what post() returns is saved and shown in errors, and a reply can echo what was sent.
        status, data = r.status_code, {"error": f"HTTP {r.status_code}: reply of {len(r.text)} characters is not JSON"}
    except requests.RequestException as e:
        status, data = 0, {"error": type(e).__name__}
    return status, data, round(time.time() - start, 1)


def chat(model, text, picture, **limits):
    content = [{"type": "text", "text": text}, {"type": "image_url", "image_url": {"url": picture}}]
    return post("/chat/completions", {"model": model, "messages": [{"role": "user", "content": content}]} | limits)


def ask_traits(photo):
    return chat(VISION_MODEL, (HERE / f"prompts/traits.{TRAITS_VERSION}.txt").read_text(), photo, max_tokens=LONGEST_REPLY)


def text_of(data):
    """What the model wrote. An error when it wrote nothing, or when anything but its own end or the reply limit ended it, such as
    the provider's safety filter: nothing is drawn then."""
    choice = data["choices"][0]
    text = choice["message"]["content"]
    if choice["finish_reason"] not in ("stop", "length") or choice["message"].get("refusal") or not isinstance(text, str) or not text.strip():
        raise ValueError("no reply")
    return text


def object_in(text):
    """The JSON object in a reply, its numbers as text."""
    return json.loads(re.search(r"\{.*\}", text, re.S)[0], parse_int=str, parse_float=str)


def plain(value, longest):
    """One short line of printable ASCII: no accents or other scripts, whose characters can cost a token each. Any other sign leaves a
    space, so that what stood around it doesn't become one word or number."""
    value = re.sub(r"(?<=[0-9])(?=[\u00bc-\u00be\u2150-\u215e])", " ", value)  # one and a half is no 11/2
    value = re.sub(r"[^\x00-\x7f\w\u0300-\u036f]", " ", unicodedata.normalize("NFKD", value).translate(SIGNS))
    return re.sub(r"[^!-~]+", " ", value.encode("ascii", "ignore").decode()).strip()[:longest]


def tokens(value, longest):
    """About the most tokens a value takes in the prompt (token_counts.json has what OpenAI's o200k counts). The reply's own limit is
    in tokens too, so plain English can count as what it takes, five letters to a token. Fewer do where a word can take more than it
    did in the reply: two at the start of a value, and one all through a value with accents or odd spaces, which plain() changes by more than SIGNS."""
    odd = re.search(r"[^ -~]|  ", value.translate(SIGNS))
    first, _, rest = plain(value, longest).partition("\n" if odd else " ")
    return sum(len(re.findall(rf"[A-Za-z][a-z]{{0,{more}}}|\s(?=[0-9])|[0-9]{{1,3}}|[^\sA-Za-z0-9]", f" {text}"))
               for text, more in ((first, 0 if odd else 1), (rest, 4)))


def written(value, longest):
    """The one way a value of a trait list goes into the image prompt, for one person and for a group of any size: a string as one
    plain line, cut to `longest` characters and to TOKENS_EACH for each, or AS_PHOTO when nothing is left of it. Also about how many tokens that takes. An error for
    anything but a string or null, which says "None"."""
    if value is None:
        value = "None"
    if not isinstance(value, str):
        raise ValueError("not a string")
    if not plain(value, longest):
        value = AS_PHOTO
    most = int(longest * TOKENS_EACH)
    longest = len(plain(value, longest))
    while (count := tokens(value, longest)) > most:
        longest -= count - most  # a token has at least one character, so this never cuts too much
    return plain(value, longest), count


def read_traits(data):
    """The trait list in a reply: the traits it has as strings or null, as written() has them, and nothing else. A reply without a list, or
    one that text_of() refuses, raises KeyError, TypeError, ValueError or IndexError."""
    said = object_in(text_of(data))
    traits = {name: written(said[name], LONGEST_TRAIT)[0] for name in TRAITS if name in said and isinstance(said[name], str | None)}
    if "pink_or_purple_clothing" in said:
        traits["pink_or_purple_clothing"] = str(said["pink_or_purple_clothing"]).lower() == "true"
    return traits


def traits_for(name, photo):
    cache = args.out / f"traits-{name}.json"
    if cache.exists():
        return json.loads(cache.read_text())
    # Again: a reply we couldn't read as a trait list has a successful line too.
    if not (call_id := hold((name, "traits", VISION_MODEL, 1), again=True)):
        raise SystemExit(f"no trait list for photo {name}")
    status, data, seconds = ask_traits(photo)
    record({"id": call_id, "photo": name, "type": "traits", "model": VISION_MODEL, "try": 1, "prompt": f"traits.{TRAITS_VERSION}", "size": "",
            "status": status, "cost_usd": find_cost(data), "seconds": seconds,
            "error": "" if status == 200 else json.dumps(data)[:400]})
    traits = read_traits(data)
    cache.write_text(json.dumps(traits, indent=2))
    return traits


def build_prompt(kind, traits, model):
    times = SCALE[kind, model]
    traits = traits | {
        "sheet_blocks": "The blocks in image 2 are the same size." if times == BLOCK[kind] else
        f"In image 2 each sprite pixel is a {times} by {times} block, so draw yours larger than those.",
    }
    text = (HERE / f"prompts/{kind}.{PROMPT_VERSION[kind]}.txt").read_text()
    text = re.sub(r"\{(\w+)\}", lambda m: str(traits[m[1]]), text)
    if traits["pink_or_purple_clothing"]:
        text = text.replace("pure magenta #FF00FF. Use no magenta, pink or purple on the figure.",
                            "pure green #00FF00. Use no bright green on the figure.")
    return text


def image_call(model, prompt, pictures, size=SIZE):
    body = {"model": model, "prompt": prompt, "images": [{"image_url": p} for p in pictures],
            "n": 1, "size": size}
    if model.startswith("openai/"):
        body |= {"quality": "medium", "background": "opaque", "output_format": "png"}
    return post("/images/edits", body)


def picture_in(data):
    """The returned picture, or None for a reply without one we can read."""
    try:
        return Image.open(io.BytesIO(base64.b64decode(data["data"][0]["b64_json"]))).convert("RGB")
    except Exception:  # Pillow raises many types on bad files, and this paid call must still be logged
        return None


def run_job(job):
    model, name, kind, pictures, prompt, n = job
    key = (name, kind, model, n)
    if not (call_id := hold(key)):
        return
    status, data, seconds = image_call(model, prompt, pictures)
    im = picture_in(data)
    shape = re.sub(r'[A-Za-z0-9+/=_-]{300,}', "<long>", json.dumps(data))
    record({"id": call_id, "photo": name, "type": kind, "model": model, "try": n, "prompt": f"{kind}.{PROMPT_VERSION[kind]}",
            "size": SIZE, "returned": f"{im.width}x{im.height}" if im else "",
            "status": "no-image" if status == 200 and not im else status, "cost_usd": find_cost(data),
            "seconds": seconds, "usage": data.get("usage") if isinstance(data, dict) else None,
            "error": "" if im else shape[:600]})
    # Logged first, so a failed save can't hide what the call cost.
    if im:
        im.save(args.out / "raw" / f"{name}_{model.split('/')[1]}_{kind}_{n}.png")


def first_bill(jobs):
    """One model's jobs, one at a time, until one has a known price. A refused or lost call has none.

    After UNPRICED calls in this run that count against the limit without one, the model is stopped:
    it may cost more than we hold, and nothing would show it.

    Returns the jobs it didn't get to: one that was billed but drew nothing isn't paid for again in this run.
    """
    def charged(model):
        return sum(counted(c) > 0 for c in calls if c["model"] == model)

    before = charged(jobs[0][0]) if jobs else 0  # calls of an earlier run, which may have been an outage
    for i, job in enumerate(jobs):
        if billed(job[0]):
            return jobs[i:]
        if charged(job[0]) - before >= UNPRICED:
            print(f"STOPPED {job[0]}: no price after {UNPRICED} calls, so no more calls to it in this run", flush=True)
            return []
        run_job(job)
    return []


def check_plan(jobs):
    """Stop when the calls still to make, at the price each model bills, would pass the limit."""
    done = {key_of(c) for c in calls if c["status"] == 200}
    left = Counter(model for model, name, kind, _, _, n in jobs if (name, kind, model, n) not in done)
    prices = {model: billed(model) for model in left}  # first_bill passes on no job without a price
    total = spent() + sum(count * prices[model] for model, count in left.items())
    if left and round(total, 6) > STOP_USD:
        plan = ", ".join(f"{count} x {model} at ${prices[model]:.4f}" for model, count in left.items())
        raise SystemExit(f"PLAN OVER THE LIMIT: ${spent():.3f} spent, still to make {plan}. "
                         f"That adds up to ${total:.2f}, over ${STOP_USD:.2f}.")


def run():
    (args.out / "raw").mkdir(parents=True, exist_ok=True)
    outside_repo(args.out / "raw")  # it may be a link
    over.clear()
    calls[:] = read_log("calls.jsonl")
    finished = {c.get("id") for c in calls}
    calls.extend(c | {"status": 0, "cost_usd": None} for c in read_log("started.jsonl") if c["id"] not in finished)
    kinds = [args.type] if args.type else list(BLOCK)
    models = list(dict.fromkeys(args.model or IMAGE_MODELS))  # each once

    @functools.cache
    def sheet(kind, model, key):
        return on_key(pair_sheet(args.examples / "pairs" / kind, kind, SCALE[kind, model]), key)

    for kind, model in SCALE:  # a missing example stops the run here, before anything is paid
        if kind in kinds:
            sheet(kind, model, MAGENTA)
    grey = {(kind, key): on_key(mannequin(Image.open(args.mannequins / MANNEQUIN[kind]), kind), key) for kind in kinds for key in (MAGENTA, GREEN)}
    jobs = []
    for path in sorted(args.photos.glob("*.png")):
        name = path.name[:2]
        if args.only_photo and name != args.only_photo:
            continue
        photo = shrink(path)
        traits = traits_for(name, photo)
        key = key_for(traits)
        for kind in kinds:
            for n in range(1, args.tries + 1):
                jobs += [(model, name, kind, (photo, sheet(k, model, key), grey[kind, key]), build_prompt(kind, traits, model), n)
                         for k, model in SCALE if k == kind and model in models]

    by_model = [[job for job in jobs if job[0] == model] for model in models]

    def run_model(jobs):
        with ThreadPoolExecutor(PARALLEL) as pool:
            list(pool.map(run_job, jobs))

    with ThreadPoolExecutor(len(models)) as pool:
        by_model = list(pool.map(first_bill, by_model))
        stop_if_over()
        check_plan([job for jobs in by_model for job in jobs])
        list(pool.map(run_model, by_model))
    print(f"measured spend ${spent():.4f}")
    stop_if_over()  # the last calls of a run have no next one to stop


def self_test():
    """Runs the whole job loop against a fake gateway whose calls cost what we hold back."""
    global post, STOP_USD
    limit, STOP_USD = STOP_USD, 15  # enough for one try of everything
    real_post = post  # the fake gateway below takes its place
    sent = []
    traits = dict.fromkeys(re.findall(r"^- (\w+):", (HERE / f"prompts/traits.{TRAITS_VERSION}.txt").read_text(), re.M),
                           "none") | {"pink_or_purple_clothing": False}
    buf = io.BytesIO()
    Image.new("RGB", (8, 8)).save(buf, "PNG")
    picture = base64.b64encode(buf.getvalue()).decode()
    # The same picture with a header that claims 30000x30000, which Pillow refuses to open.
    size = b"IHDR" + struct.pack(">II", 30000, 30000) + buf.getvalue()[24:29]
    huge = buf.getvalue()[:12] + size + struct.pack(">I", zlib.crc32(size)) + buf.getvalue()[33:]
    reply = {"cost": "real", "picture": picture}
    bills = []  # what each call really cost, whatever the gateway reports

    def post(path, body):
        sent.append(body)
        time.sleep(0.01)
        first = [b["model"] for b in sent].count(body["model"]) == 1
        if "hold" in reply and path != "/chat/completions":
            reply["hold"].touch()
        if first and "no price" in reply and path != "/chat/completions":
            return reply["no price"], {}, 0
        cost = prices.get(body["model"], most_for(body["model"]))
        if first and "cheap first" in reply:
            bills.append(0.001)
            return answer(path, {"gateway": {"cost": "0.001"}})
        bills.append(cost)
        if body["model"] == reply.get("never priced"):
            return answer(path, {})
        return answer(path, {"gateway": {"cost": str(cost) if reply["cost"] == "real" else reply["cost"]}})

    def answer(path, data):
        if path == "/chat/completions":
            return 200, data | {"choices": [{"message": {"content": json.dumps(traits)}, "finish_reason": "stop"}]}, 0
        return 200, data | {"data": [{"b64_json": reply["picture"]}]}, 0

    prices = {}  # models that bill something else than the most we expect

    def stops(why):
        """Run, and expect the run to stop itself for this reason."""
        try:
            run()
        except SystemExit as stop:
            assert why in str(stop), stop
        else:
            raise AssertionError(f"ran on without {why}")

    def drawn_by():
        return Counter(b["model"] for b in sent if b["model"] != VISION_MODEL)

    refuses_repo(p, "--out", "--photos")
    assert "Put no brand names" in (HERE / f"prompts/traits.{TRAITS_VERSION}.txt").read_text()

    with tempfile.TemporaryDirectory() as tmp:
        assert p.parse_args(["--out", tmp]).out == Path(tmp)
        args.photos, args.examples, args.mannequins = (Path(tmp) / name for name in ("photos", "examples", "mannequins"))
        args.photos.mkdir()
        args.mannequins.mkdir()
        for n in range(1, 5):
            Image.new("RGB", (20, 30)).save(args.photos / f"0{n}.png")
        for kind, (_, side) in PAIR_CELL.items():
            folder = args.examples / "pairs" / kind
            folder.mkdir(parents=True)
            grey = Image.new("RGBA", (side, side))
            grey.putpixel((3, 5), (90, 90, 90, 255))
            grey.save(args.mannequins / MANNEQUIN[kind])
            for n in range(1, 7):  # photo n is grey n, and its sprite has one pixel of red n
                Image.new("RGB", (64, 96), (n * 20,) * 3).save(folder / f"pair-0{n}-x-photo.jpg")
                sprite = Image.new("RGBA", (side, side))
                sprite.putpixel((3, 5), (n * 20, 0, 0, 255))
                sprite.save(folder / f"pair-0{n}-x-sprite.png")

        args.out = Path(tmp) / "small"
        args.tries = 1
        run()
        drawn = []
        for b in (b for b in sent if b["model"] != VISION_MODEL):
            text, sheet = b["prompt"], b["images"][1]["image_url"]
            sheet = Image.open(io.BytesIO(base64.b64decode(sheet.split(",")[1])))
            kind = next(k for k in BLOCK if f"{BLOCK[k]} by {BLOCK[k]} block" in text)
            wide, side = PAIR_CELL[kind]
            across, down = {"trainer": (1, 3), "overworld": (2, 3)}[kind]
            times = sheet.width // (across * (wide + side))
            assert sheet.size == (across * (wide + side) * times, down * side * times)
            order = {"trainer": (2, 4, 6), "overworld": (1, 2, 3, 4, 5, 6)}[kind]
            for i, n in enumerate(order):  # photo n with its own sprite beside it, on the key color
                left, top = i % across * (wide + side) * times, i // across * side * times
                assert abs(sheet.getpixel((left + times, top + times))[0] - n * 20) < 3
                x, y = left + (wide + 3) * times, top + 5 * times
                square = {sheet.getpixel((x + i, y + j)) for i in range(times) for j in range(times)}
                assert square == {(n * 20, 0, 0)}, "the sprite is not in blocks"
                assert sheet.getpixel((x - 1, y)) == MAGENTA
            assert "{" not in text, "a trait was not filled in"
            assert len(b["images"]) == 3 and "Image 3 is a grey figure" in text
            grey = Image.open(io.BytesIO(base64.b64decode(b["images"][2]["image_url"].split(",")[1])))
            edge, block = (1024 - side * BLOCK[kind]) // 2, BLOCK[kind]
            x, y = edge + 3 * block, edge + 5 * block
            assert grey.size == (1024, 1024) and grey.getpixel((0, 0)) == MAGENTA
            assert min(grey.getcolors()) == (block * block, (90, 90, 90)), "the grey figure is not in blocks"
            assert {grey.getpixel(at) for at in ((x, y), (x + block - 1, y + block - 1))} == {(90, 90, 90)}
            assert times == BLOCK[kind] or f"image 2 each sprite pixel is a {times} by {times} block" in text
            drawn.append((kind, b["model"], times))
        assert sorted(drawn) == sorted([(*k, times) for k, times in SCALE.items()] * 4), drawn
        assert len(sent) == 60
        run()
        assert len(sent) == 60, "paid twice for a call that worked"

        # A call that is still running isn't sent a second time.
        key = ("09", "trainer", "meta/muse-image-2.0", 1)
        assert hold(key) and not hold(key)
        held.clear()
        # A model named twice is still paid for once.
        sent.clear()
        args.out, args.model = Path(tmp) / "twice", ["bytedance/seedream-5.5"] * 4
        run()
        assert len(sent) == 12, len(sent)
        # Calls cut off by a killed run count at the most they could cost, and are made again.
        rows = (args.out / "calls.jsonl").read_text().splitlines()
        lost = [row for row in rows if json.loads(row)["type"] != "traits"][:3]
        (args.out / "calls.jsonl").write_text("".join(row + "\n" for row in rows if row not in lost))
        sent.clear()
        run()
        assert len(sent) == 3 and round(spent(), 3) == round(4 * MOST_PER_TRAITS_CALL + 11 * 0.05, 3), (len(sent), spent())
        args.model = None
        # A killed call counts what was held for it then, whatever the prices above say now.
        started = json.loads((args.out / "started.jsonl").read_text().splitlines()[-1])
        killed = {"model": "gone/model", "status": 0, "cost_usd": None}
        assert started["most"] == calls[-1]["most"] == 0.05
        assert counted(killed | {"most": 0.3}) == 0.3 and counted(killed) == max(IMAGE_MODELS.values())

        # A missing example costs nothing.
        sent.clear()
        lost = args.examples / "pairs/trainer/pair-04-x-photo.jpg"
        lost.rename(lost.with_name("gone.jpg"))
        args.out, args.type = Path(tmp) / "missing", "trainer"
        try:
            run()
            raise AssertionError("ran without an example photo")
        except ValueError:
            assert not sent, "paid before the examples were read"
        lost.with_name("gone.jpg").rename(lost)
        lost = args.mannequins / MANNEQUIN["trainer"]
        lost.rename(lost.with_name("gone.png"))
        try:
            run()
            raise AssertionError("ran without the grey figure")
        except FileNotFoundError:
            assert not sent, "paid before the grey figure was read"
        lost.with_name("gone.png").rename(lost)

        # A person in pink gets a green background, and pairs on green to match.
        sent.clear()
        traits["pink_or_purple_clothing"] = True
        args.out, args.type, args.only_photo = Path(tmp) / "green", "trainer", "01"
        run()
        assert len(sent) == 8 and all("pure green" in b["prompt"] for b in sent[1:])
        for b in sent[1:]:
            for part in b["images"][1:]:
                sheet = Image.open(io.BytesIO(base64.b64decode(part["image_url"].split(",")[1])))
                assert sheet.getpixel((sheet.width - 1, 0)) == GREEN
        traits["pink_or_purple_clothing"], args.type, args.only_photo = False, None, None
        STOP_USD = limit

        # One call per model, and then no more when the plan passes the limit at the billed price.
        flare, muse = "openai/gpt-image-2.6-flare", "meta/muse-image-2.0"
        args.model, args.tries, args.out = [flare, muse], 2, Path(tmp) / "plan"
        sent.clear()
        stops("PLAN OVER THE LIMIT")
        assert drawn_by() == {flare: 1, muse: 1}, drawn_by()
        sent.clear()
        stops("PLAN OVER THE LIMIT")
        assert not sent, "a second run paid again before it priced the plan"

        def stops_over(calls):
            """A bill of $0.30 where $0.02 was held ends the run after these calls, and the next run knows the price."""
            sent.clear()
            with contextlib.redirect_stdout(io.StringIO()) as printed:
                stops("OVER THE HOLD")
            assert printed.getvalue().count(f"OVER THE HOLD: {muse} billed $0.3, held $0.02\n") == 1, printed.getvalue()
            assert drawn_by() == {muse: calls}, ("a call was sent after a bill over the hold", drawn_by())
            sent.clear()
            stops("PLAN OVER THE LIMIT")
            assert not sent

        args.tries, prices[muse] = 1, 0.3
        # A call that was refused, failed or timed out has no price, so the next one gives it.
        args.model = [muse]
        for status in (400, 500, 0):
            args.out, reply["no price"] = Path(tmp) / f"no-price-{status}", status
            stops_over(calls=2)
        del reply["no price"]
        # Three calls lost in an earlier run don't count as looking for a price in this one.
        args.out = Path(tmp) / "outage"
        args.out.mkdir()
        lost = {"photo": "01", "type": "trainer", "model": muse, "status": 500, "cost_usd": None, "most": 0.02}
        (args.out / "calls.jsonl").write_text("".join(json.dumps(lost | {"id": n, "try": n}) + "\n" for n in (1, 2, 3)))
        stops_over(calls=1)
        # A model that never reports a price is stopped after three calls, and the other one still runs
        # its plan. Its real price is three times what we hold, which the run can't see.
        seedream = "bytedance/seedream-5.5"
        args.model, args.out = [muse, seedream], Path(tmp) / "unpriced"
        prices[muse], reply["never priced"] = 0.06, muse
        sent.clear()
        with contextlib.redirect_stdout(io.StringIO()) as printed:
            run()
        assert drawn_by() == {muse: 3, seedream: 8}, drawn_by()
        assert f"STOPPED {muse}: no price" in printed.getvalue(), printed.getvalue()
        assert f"STOPPED {seedream}" not in printed.getvalue(), printed.getvalue()
        del reply["never priced"]
        args.model, prices[muse] = [muse], 0.3

        # A run folder whose raw/ leads into a repo is refused before anything is paid.
        (Path(tmp) / "repo/.git").mkdir(parents=True)
        args.out = Path(tmp) / "linked"
        args.out.mkdir()
        (args.out / "raw").symlink_to(Path(tmp) / "repo")
        sent.clear()
        try:
            run()
            raise AssertionError("raw/ inside a repo was accepted")
        except argparse.ArgumentTypeError:
            assert not sent

        # A first call that is billed but draws nothing isn't sent again in the same run.
        args.out, reply["picture"] = Path(tmp) / "unreadable", "AAAA"
        prices.clear()
        sent.clear()
        run()
        assert drawn_by() == {muse: 8}, drawn_by()
        reply["picture"] = picture

        # HOLD stops before the first trait list, and in the middle of a run. A call already sent is logged.
        args.out = Path(tmp) / "hold"
        args.out.mkdir()
        (args.out / "HOLD").touch()
        sent.clear()
        stops("HOLD")
        assert not sent, "called with HOLD there"
        (args.out / "HOLD").unlink()
        reply["hold"] = args.out / "HOLD"
        stops("HOLD")
        assert drawn_by() == {muse: 1} and calls[-1]["model"] == muse and not held, drawn_by()
        del reply["hold"]
        (args.out / "HOLD").unlink()
        run()
        assert drawn_by() == {muse: 8}, "the run didn't go on after HOLD was deleted"

        # A model that starts to bill five times what we hold: the calls already sent end, and no other starts. The next run
        # holds that bill, so it goes on, and the limit still holds.
        args.out, args.tries, prices[muse], reply["cheap first"] = Path(tmp) / "dear", 2, 0.1, True
        sent.clear()
        bills.clear()
        stops("OVER THE HOLD")
        assert 2 <= drawn_by()[muse] <= 1 + PARALLEL, drawn_by()
        assert len(list((args.out / "raw").iterdir())) == drawn_by()[muse], "a paid picture wasn't saved"
        run()
        assert drawn_by() == {muse: 16} and sum(bills) <= STOP_USD, (drawn_by(), sum(bills))
        # The last call of a run has no next one to stop, and the run still ends with exit 1.
        args.out, args.only_photo, args.tries = Path(tmp) / "last", "01", 1
        sent.clear()
        stops("OVER THE HOLD")
        assert drawn_by() == {muse: 2}, drawn_by()
        args.only_photo = None
        prices.clear()
        args.model = None

        # 336 calls would cost $31. The limit holds whatever the gateway says they cost, and when
        # it returns pictures we can't read, even though a second run tries those again. The first
        # call of each model is cheap, or the price of the plan would stop the run at once.
        args.tries = 6
        for i, bad in enumerate([{}, {"cost": None}, {"cost": "NaN"}, {"cost": "-1"}, {"cost": "0"}, {"picture": "AAAA"},
                                 {"picture": base64.b64encode(huge).decode()}]):
            reply.update({"cost": "real", "picture": picture} | bad)
            sent.clear()
            bills.clear()
            args.out = Path(tmp) / f"big-{i}"
            run()
            with contextlib.suppress(SystemExit):  # the second run knows the real price
                run()
            bill = sum(bills)
            assert STOP_USD - 0.2 < round(bill, 6) <= STOP_USD, (bad, bill)
        # A refused call is free, but one that timed out may not be.
        lost_call = {"cost_usd": None, "model": "meta/muse-image-2.0", "most": 0.02}
        assert [counted(lost_call | {"status": s}) for s in (400, 429, 408, 499, 500, 0)] == [0, 0, 0.02, 0.02, 0.02, 0.02]
        assert counted(lost_call | {"cost_usd": 0.0, "status": 200}) == 0.02, "an older log's cost of 0 was believed"

        # Trait calls stop at the limit too.
        sent.clear()
        args.out = Path(tmp) / "spent"
        args.out.mkdir()
        old = {"photo": "", "type": "", "model": "", "try": 0, "status": 200, "cost_usd": STOP_USD}
        (args.out / "calls.jsonl").write_text(json.dumps(old) + "\n")
        try:
            run()
            raise AssertionError("a trait call went past the limit")
        except SystemExit:
            assert not sent

        # The real post(), answered with a reply that is not JSON: none of its text is returned, raised or saved.
        def no_json(*_, **__):
            r = requests.Response()
            r.status_code, r._content = 502, b"<html>MARKER</html>"
            return r

        STOP_USD, post, args.out = 15, real_post, Path(tmp) / "not-json"
        (args.out / "raw").mkdir(parents=True)
        calls.clear()
        held.clear()
        send, token = requests.post, os.environ.get("AI_GATEWAY_TOKEN")
        requests.post, os.environ["AI_GATEWAY_TOKEN"] = no_json, "none"
        try:
            said = post("/images/edits", {})[:2]
            assert said == (502, {"error": "HTTP 502: reply of 19 characters is not JSON"}), said
            run_job(("meta/muse-image-2.0", "01", "trainer", [], "", 1))
            try:
                traits_for("01", "")
            except Exception as error:
                assert "MARKER" not in repr(error), "the reply is in the raised error"
            else:
                raise AssertionError("read a trait list in a reply that is not JSON")
        finally:
            requests.post = send
            os.environ.pop("AI_GATEWAY_TOKEN")
            if token is not None:
                os.environ["AI_GATEWAY_TOKEN"] = token
        saved = [f.read_bytes() for f in args.out.rglob("*") if f.is_file()]
        assert len(calls) == 2 and saved and not any(b"MARKER" in f for f in saved), "the reply was saved"
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--photos", type=outside_repo)
    p.add_argument("--examples", type=Path)
    p.add_argument("--mannequins", type=Path)
    p.add_argument("--out", type=outside_repo)
    p.add_argument("--only-photo", help="photo number, such as 02")
    p.add_argument("--type", choices=list(BLOCK))
    p.add_argument("--model", action="append", choices=list(IMAGE_MODELS))
    p.add_argument("--tries", type=int, default=2)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    elif not (args.photos and args.examples and args.mannequins and args.out):
        p.error("--photos, --examples, --mannequins and --out are required")
    else:
        run()
