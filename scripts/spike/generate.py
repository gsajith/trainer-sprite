# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "requests"]
# ///
"""Model spike: photo and example sheet -> trait list -> raw sprite images, through Vercel AI Gateway.

  AI_GATEWAY_TOKEN=... uv run generate.py --photos DIR --examples DIR --out DIR
      [--only-photo 02 --type trainer --tries 1]
  uv run generate.py --self-test
      checks the spend limit, the skipping of paid calls and the request body, offline

--examples holds trainer/trainer-sheet-80.png and overworld/overworld-sheet-32.png.

Writes DIR/raw/*.png and one line per call to DIR/calls.jsonl. A call that already has a
successful line is skipped, so a stopped run can be started again without paying twice.
"""
import argparse, base64, io, json, math, os, re, struct, tempfile, threading, time, zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests
from PIL import Image

API = "https://ai-gateway.vercel.sh/v1"
VISION_MODEL = "google/gemini-3.1-flash-lite"
# Models under test, with the most one call could plausibly cost. That much is held back while a
# call is in flight, and charged when the gateway reports no cost for a call that may have run.
IMAGE_MODELS = {
    "meta/muse-image-2.0": 0.02,
    "bytedance/seedream-5.5": 0.05,
    "openai/gpt-image-2.6-flare": 0.09,
}
MOST_PER_TRAITS_CALL = 0.005
PROMPT_VERSION = "v2"
SIZE = "1024x1024"
STOP_USD = 2.0
PARALLEL = 4  # calls at once per model
# Sheet file and how many times it is enlarged. Both reach 1920x320 with square, unblurred pixels.
SHEETS = {"trainer": ("trainer/trainer-sheet-80.png", 4), "overworld": ("overworld/overworld-sheet-32.png", 10)}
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


def hold(key):
    """Set aside the most this call could cost, or say no when that could pass the limit."""
    most = IMAGE_MODELS.get(key[2], MOST_PER_TRAITS_CALL)
    with lock:
        if spent() + sum(held.values()) + most > STOP_USD:
            print("SPEND LIMIT, not calling", *key, flush=True)
            return False
        held[key] = most
        return True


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


def enlarge(path, times):
    im = Image.open(path).convert("RGB")
    im = im.resize((im.width * times, im.height * times), Image.Resampling.NEAREST)
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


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


def chat(model, text, photo):
    content = [{"type": "text", "text": text}, {"type": "image_url", "image_url": {"url": photo}}]
    return post("/chat/completions", {"model": model, "messages": [{"role": "user", "content": content}]})


def traits_for(name, photo):
    cache = args.out / f"traits-{name}.json"
    if cache.exists():
        return json.loads(cache.read_text())
    if not hold((name, "traits", VISION_MODEL, 1)):
        raise SystemExit("no money left for a trait list")
    status, data, seconds = chat(VISION_MODEL, (HERE / f"prompts/traits.{PROMPT_VERSION}.txt").read_text(), photo)
    record({"photo": name, "type": "traits", "model": VISION_MODEL, "try": 1, "prompt": f"traits.{PROMPT_VERSION}", "size": "",
            "status": status, "cost_usd": find_cost(data), "seconds": seconds,
            "error": "" if status == 200 else json.dumps(data)[:400]})
    text = data["choices"][0]["message"]["content"]
    traits = json.loads(re.search(r"\{.*\}", text, re.S)[0])
    cache.write_text(json.dumps(traits, indent=2))
    return traits


def build_prompt(kind, traits):
    text = (HERE / f"prompts/{kind}.{PROMPT_VERSION}.txt").read_text()
    text = re.sub(r"\{(\w+)\}", lambda m: str(traits[m[1]]), text)
    if traits["pink_or_purple_clothing"]:
        text = text.replace("pure magenta #FF00FF. Use no magenta, pink or purple on the figure.",
                            "pure green #00FF00. Use no bright green on the figure.")
    return text


def image_call(model, prompt, photo, sheet):
    body = {"model": model, "prompt": prompt, "images": [{"image_url": photo}, {"image_url": sheet}],
            "n": 1, "size": SIZE}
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
    model, name, kind, photo, sheet, prompt, n = job
    key = (name, kind, model, n)
    with lock:
        if any(key_of(c) == key and c["status"] == 200 for c in calls):
            return
    if not hold(key):
        return
    status, data, seconds = image_call(model, prompt, photo, sheet)
    im = picture_in(data)
    shape = re.sub(r'[A-Za-z0-9+/=_-]{300,}', "<long>", json.dumps(data))
    record({"photo": name, "type": kind, "model": model, "try": n, "prompt": f"{kind}.{PROMPT_VERSION}",
            "size": SIZE, "returned": f"{im.width}x{im.height}" if im else "",
            "status": "no-image" if status == 200 and not im else status, "cost_usd": find_cost(data),
            "seconds": seconds, "usage": data.get("usage") if isinstance(data, dict) else None,
            "error": "" if im else shape[:600]})
    # Logged first, so a failed save can't hide what the call cost.
    if im:
        im.save(args.out / "raw" / f"{name}_{model.split('/')[1]}_{kind}_{n}.png")


def run():
    (args.out / "raw").mkdir(parents=True, exist_ok=True)
    log = args.out / "calls.jsonl"
    calls[:] = [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []
    sheets = {kind: enlarge(args.examples / file, times) for kind, (file, times) in SHEETS.items()}
    jobs = []
    for path in sorted(args.photos.glob("*.png")):
        name = path.name[:2]
        if args.only_photo and name != args.only_photo:
            continue
        photo = shrink(path)
        traits = traits_for(name, photo)
        for kind in [args.type] if args.type else ["overworld", "trainer"]:
            for n in range(1, args.tries + 1):
                jobs.append((name, kind, photo, sheets[kind], build_prompt(kind, traits), n))

    def run_model(model):
        with ThreadPoolExecutor(PARALLEL) as pool:
            list(pool.map(run_job, [(model, *job) for job in jobs]))

    models = args.model or list(IMAGE_MODELS)
    with ThreadPoolExecutor(len(models)) as pool:
        list(pool.map(run_model, models))
    print(f"measured spend ${spent():.4f}")


def self_test():
    """Runs the whole job loop against a fake gateway whose calls cost what we hold back."""
    global post
    sent = []
    traits = dict.fromkeys(re.findall(r"^- (\w+):", (HERE / f"prompts/traits.{PROMPT_VERSION}.txt").read_text(), re.M),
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
        if path == "/chat/completions":
            return 200, data | {"choices": [{"message": {"content": json.dumps(traits)}}]}, 0
        return 200, data | {"data": [{"b64_json": reply["picture"]}]}, 0

    with tempfile.TemporaryDirectory() as tmp:
        args.photos, args.examples = Path(tmp) / "photos", Path(tmp) / "examples"
        args.photos.mkdir()
        for n in range(1, 5):
            Image.new("RGB", (20, 30)).save(args.photos / f"0{n}.png")
        for file, _ in SHEETS.values():
            (args.examples / file).parent.mkdir(parents=True)
            Image.new("RGB", (6, 1)).save(args.examples / file)

        args.out = Path(tmp) / "small"
        args.tries = 1
        run()
        images = [b for b in sent if "images" in b]
        assert len(images) == 24 and len(sent) == 28, len(sent)
        assert all(len(b["images"]) == 2 for b in images)
        assert not any("{" in b["prompt"] for b in images), "a trait was not filled in"
        run()
        assert len(sent) == 28, "paid twice for a call that worked"

        # 144 calls would cost $7.68. The limit holds whatever the gateway says they cost, and when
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
            assert 1.9 < bill <= STOP_USD, (bad, bill)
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
    p.add_argument("--type", choices=list(SHEETS))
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
