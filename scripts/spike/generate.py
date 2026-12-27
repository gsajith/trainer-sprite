# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "requests"]
# ///
"""Model spike: photo -> trait list -> raw sprite images, through Vercel AI Gateway.

  AI_GATEWAY_TOKEN=... uv run generate.py --photos DIR --out DIR [--only-photo 02 --type trainer --tries 1]

Writes DIR/raw/*.png and one line per call to DIR/calls.jsonl. A call that already has a
successful line is skipped, so a stopped run can be started again without paying twice.
"""
import argparse, base64, io, json, os, re, threading, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests
from PIL import Image

API = "https://ai-gateway.vercel.sh/v1"
VISION_MODEL = "google/gemini-3.1-flash-lite"
IMAGE_MODELS = [
    "google/gemini-3-pro-image",
    "openai/gpt-image-2.6-flare",
    "bfl/flux-kontext-pro",
    "bytedance/seedream-5.5",
    "meta/muse-image-2.0",
]
PROMPT_VERSION = "v1"
SIZE = "1024x1024"
STOP_USD = 7.0
PARALLEL = 4  # calls at once per model
RESERVE_USD = 1.2  # more than the calls in flight could add: PARALLEL per model, about $0.27 a round
HERE = Path(__file__).parent

p = argparse.ArgumentParser()
p.add_argument("--photos", type=Path, required=True)
p.add_argument("--out", type=Path, required=True)
p.add_argument("--only-photo", help="photo number, such as 02")
p.add_argument("--type", choices=["overworld", "trainer"])
p.add_argument("--model", action="append")
p.add_argument("--tries", type=int, default=2)
args = p.parse_args()

HEADERS = {"Authorization": f"Bearer {os.environ['AI_GATEWAY_TOKEN']}"}
LOG = args.out / "calls.jsonl"
(args.out / "raw").mkdir(parents=True, exist_ok=True)
lock = threading.Lock()
calls = [json.loads(line) for line in LOG.read_text().splitlines()] if LOG.exists() else []


def spent():
    return sum(c["cost_usd"] or 0 for c in calls)


def record(row):
    with lock:
        calls.append(row)
        with LOG.open("a") as f:
            f.write(json.dumps(row) + "\n")
        print(f"{row['photo']} {row['type']:9} {row['model']:28} try {row['try']} "
              f"{row['status']} ${row['cost_usd']} {row['seconds']}s  total ${spent():.3f}", flush=True)


def shrink(path):
    """What a browser would send: 1024 px on the long edge, no metadata."""
    im = Image.open(path).convert("RGB")
    im.thumbnail((1024, 1024), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=92)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()


def find_cost(obj):
    """Metadata sits in different places per endpoint, so look for the gateway block anywhere."""
    if isinstance(obj, dict):
        gw = obj.get("gateway")
        if isinstance(gw, dict) and "cost" in gw:
            return float(gw.get("gatewayCost") or gw["cost"])
        obj = list(obj.values())
    if isinstance(obj, list):
        for v in obj:
            if (cost := find_cost(v)) is not None:
                return cost
    return None


def post(path, body):
    start = time.time()
    r = requests.post(API + path, headers=HEADERS, json=body, timeout=400)
    seconds = round(time.time() - start, 1)
    try:
        data = r.json()
    except ValueError:
        data = {"error": r.text[:500]}
    return r.status_code, data, seconds


def chat(model, text, photo, **extra):
    content = [{"type": "text", "text": text}, {"type": "image_url", "image_url": {"url": photo}}]
    return post("/chat/completions", {"model": model, "messages": [{"role": "user", "content": content}], **extra})


def traits_for(name, photo):
    cache = args.out / f"traits-{name}.json"
    if cache.exists():
        return json.loads(cache.read_text())
    status, data, seconds = chat(VISION_MODEL, (HERE / "prompts/traits.v1.txt").read_text(), photo)
    record({"photo": name, "type": "traits", "model": VISION_MODEL, "try": 1, "prompt": "traits.v1", "size": "",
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


def image_call(model, prompt, photo):
    if model.startswith("google/"):
        status, data, seconds = chat(model, prompt, photo, modalities=["text", "image"], providerOptions={
            "google": {"imageConfig": {"aspectRatio": "1:1", "imageSize": "1K"}}})
        images = data["choices"][0]["message"].get("images", []) if status == 200 else []
        b64 = images[0]["image_url"]["url"].split(",", 1)[1] if images else None
    else:
        body = {"model": model, "prompt": prompt, "images": [{"image_url": photo}], "n": 1, "size": SIZE}
        if model.startswith("openai/"):
            body |= {"quality": "medium", "background": "opaque", "output_format": "png"}
        if model.startswith("bfl/"):
            body["providerOptions"] = {"blackForestLabs": {"outputFormat": "png"}}
        status, data, seconds = post("/images/edits", body)
        b64 = data["data"][0].get("b64_json") if status == 200 and data.get("data") else None
    return status, data, seconds, b64


def run_job(job):
    model, name, kind, photo, prompt, n = job
    key = (name, kind, model, n)
    with lock:
        if any((c["photo"], c["type"], c["model"], c["try"]) == key and c["status"] == 200 for c in calls):
            return
        if spent() + RESERVE_USD > STOP_USD:
            print("spend limit reached, skipping", *key, flush=True)
            return
    try:
        status, data, seconds, b64 = image_call(model, prompt, photo)
    except requests.RequestException as e:
        status, data, seconds, b64 = 0, {"error": type(e).__name__}, 0, None
    got = ""
    if b64:
        im = Image.open(io.BytesIO(base64.b64decode(b64)))
        got = f"{im.width}x{im.height}"
        im.save(args.out / "raw" / f"{name}_{model.split('/')[1]}_{kind}_{n}.png")
    shape = re.sub(r'[A-Za-z0-9+/=_-]{300,}', "<long>", json.dumps(data))
    record({"photo": name, "type": kind, "model": model, "try": n, "prompt": f"{kind}.{PROMPT_VERSION}",
            "size": SIZE, "returned": got, "status": status if b64 else (status if status != 200 else "no-image"),
            "cost_usd": find_cost(data), "seconds": seconds, "error": "" if b64 else shape[:600]})
    if os.environ.get("SPIKE_DEBUG"):
        print(shape[:1800], flush=True)


jobs = []
for path in sorted(args.photos.glob("*.png")):
    name = path.name[:2]
    if args.only_photo and name != args.only_photo:
        continue
    photo = shrink(path)
    traits = traits_for(name, photo)
    for kind in [args.type] if args.type else ["overworld", "trainer"]:
        for n in range(1, args.tries + 1):
            jobs.append((name, kind, photo, build_prompt(kind, traits), n))


def run_model(model):
    with ThreadPoolExecutor(PARALLEL) as pool:
        list(pool.map(run_job, [(model, *job) for job in jobs]))


models = args.model or IMAGE_MODELS
with ThreadPoolExecutor(len(models)) as pool:
    list(pool.map(run_model, models))
print(f"measured spend ${spent():.4f}")
