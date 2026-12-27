# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy", "psycopg[binary]"]
# ///
"""Load the tagged reference sprites into the database DATABASE_URL names, replacing what is there.

  vercel env run -e development -- uv run --managed-python --python 3.12 \
      scripts/load-reference-sprites.py "<examples folder>" ["<kept list>"]

The kept list is a text file with one sprite number per line, such as 2.10. Other lines are notes.
The matcher picks from those sprites only. Without a list it picks from all of them.
"""
import io, os, re, sys
from pathlib import Path

import psycopg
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


marks = s.MARKS["trainer"]
ids = [*marks["standing"], *(i for group in marks["left_out"].values() for i in group)]
cut = {name: Image.fromarray(sprite) for name, sprite in s.load(Path(sys.argv[1]), "trainer", ids).items()}
kept = set(cut)
if len(sys.argv) > 2:
    lines = [line.strip() for line in Path(sys.argv[2]).read_text().splitlines()]
    kept = {line for line in lines if re.fullmatch(r"\d+\.\d+", line)}
    if not kept or kept - set(cut):
        sys.exit(f"The kept list has no sprite numbers, or some that aren't sprites: {sorted(kept - set(cut))}")
rows = [(name, png(image), png(enlarged(image)), name in kept) for name, image in cut.items()]
with psycopg.connect(os.environ["DATABASE_URL"]) as db:  # one transaction: all of them or none
    db.execute("delete from reference_sprites")
    with db.cursor() as cursor:
        cursor.executemany("insert into reference_sprites (id, png, enlarged, kept) values (%s, %s, %s, %s)", rows)
print(f"Loaded {len(rows)} sprites, {len(kept)} kept.")
