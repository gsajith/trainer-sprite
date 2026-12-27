# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy", "psycopg[binary]"]
# ///
"""Load the tagged reference sprites into the database DATABASE_URL names, replacing what is there.

  vercel env run -e development -- uv run --managed-python --python 3.12 \
      scripts/load-reference-sprites.py "<examples folder>" ["<kept list>"] [--yes]

It prints the host it writes to. Any host but the dev database's, which .env.local names, needs --yes.
Read that line: `vercel env run -e production` can't read a sensitive value, and .env.local's is used instead.

The kept list is a text file with one sprite number per line, such as 2.10. Other lines are notes.
The matcher picks from those sprites only. Without a list it picks from all of them.
"""
import argparse, io, os, re, sys
from pathlib import Path

import psycopg
from psycopg.conninfo import conninfo_to_dict
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent / "spike/style"))
import sprites as s


def png(image):
    out = io.BytesIO()
    image.save(out, "PNG", optimize=True)
    return out.getvalue()


def enlarged(image):
    """What Jev sees: 4 times the size with hard edges, on white, no side under its 280 pixel minimum."""
    big = image.resize((image.width * 4, image.height * 4), Image.NEAREST)
    page = Image.new("RGB", (max(big.width, 280), max(big.height, 280)), "white")
    page.paste(big, ((page.width - big.width) // 2, page.height - big.height), big)
    return page


p = argparse.ArgumentParser()
p.add_argument("examples", type=Path)
p.add_argument("kept", type=Path, nargs="?")
p.add_argument("--yes", action="store_true", help="write to a database that isn't the dev one")
args = p.parse_args()


def server(url):
    """The host an address connects to, and its hostaddr when it names one. Never the password."""
    try:
        parts = conninfo_to_dict(url)
    except psycopg.Error:  # its message quotes the address
        sys.exit("DATABASE_URL isn't a database address. It starts with postgres:// or postgresql://.")
    return " at ".join(str(parts[name]) for name in ("host", "hostaddr") if name in parts)


host = server(os.environ["DATABASE_URL"])
local = Path(__file__).parent.parent / ".env.local"
dev = re.search(r"^DATABASE_URL=[\"']?([^\"'\n]+)", local.read_text() if local.exists() else "", re.M)
is_dev = bool(dev) and host == server(dev[1])
print(f"Database host: {host}, {'the dev database' if is_dev else 'NOT the dev database'}", flush=True)
if not is_dev and not args.yes:
    sys.exit("Nothing written. Add --yes to write there.")

marks = s.MARKS["trainer"]
ids = [*marks["standing"], *(i for group in marks["left_out"].values() for i in group)]
cut = {name: Image.fromarray(sprite) for name, sprite in s.load(args.examples, "trainer", ids).items()}
kept = set(cut)
if args.kept:
    lines = [line.strip() for line in args.kept.read_text().splitlines()]
    kept = {line for line in lines if re.fullmatch(r"\d+\.\d+", line)}
    if not kept or kept - set(cut):
        sys.exit(f"The kept list has no sprite numbers, or some that aren't sprites: {sorted(kept - set(cut))}")
rows = [(name, png(image), png(enlarged(image)), name in kept) for name, image in cut.items()]
with psycopg.connect(os.environ["DATABASE_URL"]) as db:  # one transaction: all of them or none
    db.execute("delete from reference_sprites")
    with db.cursor() as cursor:
        cursor.executemany("insert into reference_sprites (id, png, enlarged, kept) values (%s, %s, %s, %s)", rows)
print(f"Loaded {len(rows)} sprites, {len(kept)} kept, into {host}.")
