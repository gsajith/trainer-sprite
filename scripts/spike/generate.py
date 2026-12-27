# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "requests"]
# ///
"""Model spike: photo and examples -> trait list -> raw sprite images, through Vercel AI Gateway.

  AI_GATEWAY_TOKEN=... uv run generate.py --photos DIR --examples DIR --out DIR
      [--only-photo 02 --type trainer --tries 1]
  uv run generate.py --self-test
      checks the spend limit, the skipping of paid calls and the request body, offline

--examples holds pairs/trainer/pair-NN-name-photo.jpg and -sprite.png, matched by number, and
overworld/overworld-sheet-32.png.

Writes DIR/raw/*.png and one line per call to DIR/calls.jsonl. A call that already has a
successful line is skipped, so a stopped run can be started again without paying twice. Each call is
also written to DIR/started.jsonl before it is sent: one with no result there, because the run was
killed, counts against the limit at the most it could cost. Don't run two at once on one --out.
"""
import argparse, base64, functools, io, json, math, os, re, struct, tempfile, threading, time, uuid, zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests
from PIL import Image, ImageOps

API = "https://ai-gateway.vercel.sh/v1"
VISION_MODEL = "google/gemini-3.1-flash-lite"
# Models under test, with the most one call could plausibly cost. That much is held back while a
# call is in flight, and charged when the gateway reports no cost for a call that may have run.
IMAGE_MODELS = {
    "meta/muse-image-2.0": 0.02,
    "bytedance/seedream-5.5": 0.05,
    "openai/gpt-image-2.6-flare": 0.17,
    "google/gemini-3-pro-image": 0.17,
}
MOST_PER_TRAITS_CALL = 0.005
PROMPT_VERSION = {"trainer": "v4", "overworld": "v3"}
TRAITS_VERSION = "v2"
SIZE = "1024x1024"
STOP_USD = 1.20
PARALLEL = 4  # calls at once per model
OVERWORLD_SHEET = "overworld/overworld-sheet-32.png"
# The before and after pairs a trainer call gets. In 01, 03 and 05 a symbol shows.
PAIRS = ("02", "04", "06")
PAIR_CELL = (48, 80)  # width a photo is cropped to and height of a row, in sprite pixels
BLOCK = {"trainer": 12, "overworld": 32}  # the size of one sprite pixel the prompt asks for
# How many times each model's example sprites are enlarged: the most it takes without shrinking the
# sheet, as far as its input token count shows. Found by sending sheets of different sizes and
# looking for the size where the count stops growing. GPT Image takes 1,536 patches of 32 pixels and
# Muse about 10,000 of 16. Google bills every picture the same, so its limit is a guess. Seedream
# reports no tokens.
SCALE = {
    ("trainer", "bytedance/seedream-5.5"): 12,
    ("trainer", "openai/gpt-image-2.6-flare"): 7,
    ("overworld", "meta/muse-image-2.0"): 20,
    ("overworld", "bytedance/seedream-5.5"): 32,
    ("overworld", "openai/gpt-image-2.6-flare"): 16,
    ("overworld", "google/gemini-3-pro-image"): 16,
}
MAGENTA, GREEN = (255, 0, 255), (0, 255, 0)
HERE = Path(__file__).parent

lock = threading.Lock()
calls = []
held = {}  # dollars held back for calls in flight


def charge(call):
    if call["cost_usd"] is not None:
        return call["cost_usd"]
    refused = isinstance(call["status"], int) and 400 <= call["status"] < 500
    return 0 if refused else IMAGE_MODELS.get(call["model"], MOST_PER_TRAITS_CALL)


def spent():
    return sum(map(charge, calls))


def key_of(call):
    return call["photo"], call["type"], call["model"], call["try"]


def hold(key, again=False):
    """Set aside the most this call could cost and return an id for it. None means don't call:
    it could pass the limit, is already running, or has worked before (unless again is set).
    """
    most = IMAGE_MODELS.get(key[2], MOST_PER_TRAITS_CALL)
    with lock:
        if key in held or not again and any(key_of(c) == key and c["status"] == 200 for c in calls):
            return None
        if spent() + sum(held.values()) + most > STOP_USD:
            print("SPEND LIMIT, not calling", *key, flush=True)
            return None
        held[key] = most
        call = {"id": uuid.uuid4().hex, **dict(zip(("photo", "type", "model", "try"), key))}
        with (args.out / "started.jsonl").open("a") as f:
            f.write(json.dumps(call) + "\n")
        return call["id"]


def read_log(name):
    log = args.out / name
    return [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []


def record(row):
    with lock:
        calls.append(row)
        held.pop(key_of(row), None)
        with (args.out / "calls.jsonl").open("a") as f:
            f.write(json.dumps(row) + "\n")
        print(f"{row['photo']} {row['type']:9} {row['model']:28} try {row['try']} "
              f"{row['status']} ${row['cost_usd']} {row['seconds']}s  total ${spent():.3f}", flush=True)


def shrink(path):
    """What a browser would send: 1024 px on the long edge, no metadata."""
    im = Image.open(path).convert("RGB")
    im.info.clear()
    im.thumbnail((1024, 1024), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=92)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()


def png(im):
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def example_sheet(path, times):
    """The six sprites of the one-row sheet in two rows, enlarged with square, unblurred pixels."""
    im = Image.open(path).convert("RGB")
    w, h = im.width // 2, im.height
    grid = Image.new("RGB", (w, 2 * h))
    for row in (0, 1):
        grid.paste(im.crop((row * w, 0, (row + 1) * w, h)), (0, row * h))
    return png(grid.resize((grid.width * times, grid.height * times), Image.Resampling.NEAREST))


def pair_sheet(folder, times, key):
    """One row per pair: the photo, then its sprite enlarged with square pixels on the key color."""
    wide, tall = PAIR_CELL
    sheet = Image.new("RGB", ((wide + tall) * times, len(PAIRS) * tall * times), key)
    for row, number in enumerate(PAIRS):
        [photo], [sprite] = (list(folder.glob(f"pair-{number}-*-{part}.*")) for part in ("photo", "sprite"))
        photo = ImageOps.fit(Image.open(photo).convert("RGB"), (wide * times, tall * times), Image.Resampling.LANCZOS)
        sprite = Image.open(sprite).convert("RGBA").resize((tall * times, tall * times), Image.Resampling.NEAREST)
        sheet.paste(photo, (0, row * tall * times))
        sheet.paste(sprite, (wide * times, row * tall * times), sprite)
    return png(sheet)


def find_cost(obj):
    """Metadata sits in different places per endpoint, so look for the gateway block anywhere.

    None when there is no usable number: charge() then counts the most the call could cost.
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
        r = requests.post(API + path, headers=headers, json=body, timeout=400)
        status, data = r.status_code, r.json()
    except requests.JSONDecodeError:
        status, data = r.status_code, {"error": r.text[:500]}
    except requests.RequestException as e:
        status, data = 0, {"error": type(e).__name__}
    return status, data, round(time.time() - start, 1)


def chat(model, text, *pictures, **options):
    content = [{"type": "text", "text": text}, *({"type": "image_url", "image_url": {"url": p}} for p in pictures)]
    return post("/chat/completions", {"model": model, "messages": [{"role": "user", "content": content}]} | options)


def traits_for(name, photo):
    cache = args.out / f"traits-{name}.json"
    if cache.exists():
        return json.loads(cache.read_text())
    # Again: a reply we couldn't read as a trait list has a successful line too.
    if not (call_id := hold((name, "traits", VISION_MODEL, 1), again=True)):
        raise SystemExit("no money left for a trait list")
    status, data, seconds = chat(VISION_MODEL, (HERE / f"prompts/traits.{TRAITS_VERSION}.txt").read_text(), photo)
    record({"id": call_id, "photo": name, "type": "traits", "model": VISION_MODEL, "try": 1, "prompt": f"traits.{TRAITS_VERSION}", "size": "",
            "status": status, "cost_usd": find_cost(data), "seconds": seconds,
            "error": "" if status == 200 else json.dumps(data)[:400]})
    text = data["choices"][0]["message"]["content"]
    traits = json.loads(re.search(r"\{.*\}", text, re.S)[0])
    cache.write_text(json.dumps(traits, indent=2))
    return traits


def build_prompt(kind, traits, model):
    times = SCALE[kind, model]
    traits = traits | {
        "sheet_layout": "in two rows of three",
        "sheet_blocks": "The blocks in image 2 are the same size." if times == BLOCK[kind] else
        f"In image 2 each sprite pixel is a {times} by {times} block, so draw yours larger than those.",
    }
    text = (HERE / f"prompts/{kind}.{PROMPT_VERSION[kind]}.txt").read_text()
    text = re.sub(r"\{(\w+)\}", lambda m: str(traits[m[1]]), text)
    if traits["pink_or_purple_clothing"]:
        text = text.replace("pure magenta #FF00FF. Use no magenta, pink or purple on the figure.",
                            "pure green #00FF00. Use no bright green on the figure.")
    return text


def image_call(model, prompt, photo, sheet):
    if model.startswith("google/"):  # draws through the chat endpoint, not the images one
        return chat(model, prompt, photo, sheet, modalities=["text", "image"],
                    providerOptions={"google": {"imageConfig": {"aspectRatio": "1:1", "imageSize": "1K"}}})
    body = {"model": model, "prompt": prompt, "images": [{"image_url": photo}, {"image_url": sheet}],
            "n": 1, "size": SIZE}
    if model.startswith("openai/"):
        body |= {"quality": "medium", "background": "opaque", "output_format": "png"}
    return post("/images/edits", body)


def picture_in(data):
    """The returned picture, or None for a reply without one we can read."""
    try:
        if "choices" in data:
            b64 = data["choices"][0]["message"]["images"][0]["image_url"]["url"].split(",", 1)[1]
        else:
            b64 = data["data"][0]["b64_json"]
        return Image.open(io.BytesIO(base64.b64decode(b64))).convert("RGB")
    except Exception:  # Pillow raises many types on bad files, and this paid call must still be logged
        return None


def run_job(job):
    model, name, kind, photo, sheet, prompt, n = job
    key = (name, kind, model, n)
    if not (call_id := hold(key)):
        return
    status, data, seconds = image_call(model, prompt, photo, sheet)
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


def run():
    (args.out / "raw").mkdir(parents=True, exist_ok=True)
    calls[:] = read_log("calls.jsonl")
    finished = {c.get("id") for c in calls}
    calls.extend(c | {"status": 0, "cost_usd": None} for c in read_log("started.jsonl") if c["id"] not in finished)
    kinds = [args.type] if args.type else list(BLOCK)
    models = args.model or list(IMAGE_MODELS)

    @functools.cache
    def sheet(kind, model, key):
        if kind == "trainer":
            return pair_sheet(args.examples / "pairs/trainer", SCALE[kind, model], key)
        return example_sheet(args.examples / OVERWORLD_SHEET, SCALE[kind, model])

    if not any(kind in kinds and model in models for kind, model in SCALE):
        raise SystemExit("none of these models has a sheet size for this type")
    for kind, model in SCALE:  # a missing example stops the run here, before anything is paid
        if kind in kinds:
            sheet(kind, model, MAGENTA)
    jobs = []
    for path in sorted(args.photos.glob("*.png")):
        name = path.name[:2]
        if args.only_photo and name != args.only_photo:
            continue
        photo = shrink(path)
        traits = traits_for(name, photo)
        key = GREEN if traits["pink_or_purple_clothing"] else MAGENTA
        for kind in kinds:
            for n in range(1, args.tries + 1):
                jobs += [(model, name, kind, photo, sheet(k, model, key), build_prompt(kind, traits, model), n)
                         for k, model in SCALE if k == kind]

    def run_model(model):
        with ThreadPoolExecutor(PARALLEL) as pool:
            list(pool.map(run_job, [job for job in jobs if job[0] == model]))

    with ThreadPoolExecutor(len(models)) as pool:
        list(pool.map(run_model, models))
    print(f"measured spend ${spent():.4f}")


def self_test():
    """Runs the whole job loop against a fake gateway whose calls cost what we hold back."""
    global post, STOP_USD
    limit, STOP_USD = STOP_USD, 5  # enough for one try of everything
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

    def post(path, body):
        sent.append(body)
        time.sleep(0.01)
        cost = IMAGE_MODELS.get(body["model"], MOST_PER_TRAITS_CALL)
        data = {"gateway": {"cost": str(cost) if reply["cost"] == "real" else reply["cost"]}}
        if "modalities" in body:
            url = "data:image/png;base64," + reply["picture"]
            return 200, data | {"choices": [{"message": {"images": [{"image_url": {"url": url}}]}}]}, 0
        if path == "/chat/completions":
            return 200, data | {"choices": [{"message": {"content": json.dumps(traits)}}]}, 0
        return 200, data | {"data": [{"b64_json": reply["picture"]}]}, 0

    with tempfile.TemporaryDirectory() as tmp:
        args.photos, args.examples = Path(tmp) / "photos", Path(tmp) / "examples"
        args.photos.mkdir()
        for n in range(1, 5):
            Image.new("RGB", (20, 30)).save(args.photos / f"0{n}.png")
        (args.examples / OVERWORLD_SHEET).parent.mkdir(parents=True)
        Image.new("RGB", (6, 1)).save(args.examples / OVERWORLD_SHEET)
        pairs = args.examples / "pairs/trainer"
        pairs.mkdir(parents=True)
        for n in range(1, 7):  # photo n is grey n, and its sprite has one pixel of red n
            Image.new("RGB", (1024, 1536), (n * 20,) * 3).save(pairs / f"pair-0{n}-x-photo.jpg")
            sprite = Image.new("RGBA", (80, 80))
            sprite.putpixel((3, 5), (n * 20, 0, 0, 255))
            sprite.save(pairs / f"pair-0{n}-x-sprite.png")

        args.out = Path(tmp) / "small"
        args.tries = 1
        run()
        drawn = []
        for b in (b for b in sent if b["model"] != VISION_MODEL):
            parts = b["messages"][0]["content"] if "messages" in b else [{"text": b["prompt"]}, *b["images"]]
            text, urls = parts[0]["text"], [i["image_url"] for i in parts[1:]]
            sheet = [u["url"] if isinstance(u, dict) else u for u in urls][1]
            sheet = Image.open(io.BytesIO(base64.b64decode(sheet.split(",")[1])))
            kind = next(k for k in BLOCK if f"{BLOCK[k]} by {BLOCK[k]} block" in text)
            across, down = (128, 240) if kind == "trainer" else (3, 2)
            times = sheet.width // across
            assert sheet.size == (across * times, down * times)
            if kind == "trainer":  # photo n and its own sprite share a row, on the key color
                for row, n in enumerate((2, 4, 6)):
                    top = row * 80 * times
                    assert abs(sheet.getpixel((times, top + times))[0] - n * 20) < 3
                    x, y = (48 + 3) * times, top + 5 * times
                    square = {sheet.getpixel((x + i, y + j)) for i in range(times) for j in range(times)}
                    assert square == {(n * 20, 0, 0)}, "the sprite is not in blocks"
                    assert sheet.getpixel((x - 1, y)) == MAGENTA
            assert "{" not in text, "a trait was not filled in"
            assert times == BLOCK[kind] or f"image 2 each sprite pixel is a {times} by {times} block" in text
            drawn.append((kind, b["model"], times))
        assert sorted(drawn) == sorted([(*k, times) for k, times in SCALE.items()] * 4), drawn
        assert len(sent) == 28
        run()
        assert len(sent) == 28, "paid twice for a call that worked"

        # A model named twice is still paid for once.
        sent.clear()
        args.out, args.model = Path(tmp) / "twice", ["meta/muse-image-2.0"] * 4
        run()
        assert len(sent) == 8, len(sent)
        # Calls cut off by a killed run count at the most they could cost, and are made again.
        rows = (args.out / "calls.jsonl").read_text().splitlines()
        lost = [row for row in rows if json.loads(row)["type"] != "traits"][:3]
        (args.out / "calls.jsonl").write_text("".join(row + "\n" for row in rows if row not in lost))
        sent.clear()
        run()
        assert len(sent) == 3 and round(spent(), 3) == round(4 * MOST_PER_TRAITS_CALL + 7 * 0.02, 3), (len(sent), spent())
        args.model = None

        # A missing example costs nothing.
        sent.clear()
        lost = pairs / "pair-04-x-photo.jpg"
        lost.rename(pairs / "gone.jpg")
        args.out, args.type = Path(tmp) / "missing", "trainer"
        try:
            run()
            raise AssertionError("ran without an example photo")
        except ValueError:
            assert not sent, "paid before the examples were read"
        (pairs / "gone.jpg").rename(lost)

        # Neither does asking for a model that has no trainer sheet.
        args.out, args.model = Path(tmp) / "nothing", ["meta/muse-image-2.0"]
        try:
            run()
            raise AssertionError("ran with nothing to draw")
        except SystemExit:
            assert not sent, "paid for trait lists with nothing to draw"
        args.model = None

        # A person in pink gets a green background, and pairs on green to match.
        sent.clear()
        traits["pink_or_purple_clothing"] = True
        args.out, args.type, args.only_photo = Path(tmp) / "green", "trainer", "01"
        run()
        assert len(sent) == 3 and all("pure green" in b["prompt"] for b in sent[1:])
        for b in sent[1:]:
            sheet = Image.open(io.BytesIO(base64.b64decode(b["images"][1]["image_url"].split(",")[1])))
            assert sheet.getpixel((sheet.width - 1, 0)) == GREEN
        traits["pink_or_purple_clothing"], args.type, args.only_photo = False, None, None
        STOP_USD = limit

        # 144 calls would cost $15. The limit holds whatever the gateway says they cost, and when
        # it returns pictures we can't read, even though a second run tries those again.
        args.tries = 6
        for i, bad in enumerate([{}, {"cost": None}, {"cost": "NaN"}, {"cost": "-1"}, {"picture": "AAAA"},
                                 {"picture": base64.b64encode(huge).decode()}]):
            reply.update({"cost": "real", "picture": picture} | bad)
            sent.clear()
            args.out = Path(tmp) / f"big-{i}"
            run()
            run()
            bill = sum(IMAGE_MODELS.get(b["model"], MOST_PER_TRAITS_CALL) for b in sent)
            assert STOP_USD - 0.2 < round(bill, 6) <= STOP_USD, (bad, bill)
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
    print("ok")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--photos", type=Path)
    p.add_argument("--examples", type=Path)
    p.add_argument("--out", type=Path)
    p.add_argument("--only-photo", help="photo number, such as 02")
    p.add_argument("--type", choices=list(BLOCK))
    p.add_argument("--model", action="append", choices=list(IMAGE_MODELS))
    p.add_argument("--tries", type=int, default=2)
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
    elif not (args.photos and args.examples and args.out):
        p.error("--photos, --examples and --out are required")
    else:
        run()
