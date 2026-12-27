# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy", "scipy", "psycopg[binary]"]
# ///
"""Load the tagged reference sprites into the database DATABASE_URL names, replacing what is there.

  vercel env run -e development -- uv run --managed-python --python 3.12 \
      scripts/load-reference-sprites.py "<examples folder>"
"""
import io, os, sys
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
rows = [(name, png(image), png(enlarged(image))) for name, image in cut.items()]
with psycopg.connect(os.environ["DATABASE_URL"]) as db:  # one transaction: all of them or none
    db.execute("delete from reference_sprites")
    with db.cursor() as cursor:
        cursor.executemany("insert into reference_sprites (id, png, enlarged) values (%s, %s, %s)", rows)
print(f"Loaded {len(rows)} sprites.")
