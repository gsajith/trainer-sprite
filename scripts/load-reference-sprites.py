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


def png(sprite):
    out = io.BytesIO()
    Image.fromarray(sprite).save(out, "PNG", optimize=True)
    return out.getvalue()


marks = s.MARKS["trainer"]
ids = [*marks["standing"], *(i for group in marks["left_out"].values() for i in group)]
rows = [(name, png(sprite)) for name, sprite in s.load(Path(sys.argv[1]), "trainer", ids).items()]
with psycopg.connect(os.environ["DATABASE_URL"]) as db:  # one transaction: all of them or none
    db.execute("delete from reference_sprites")
    with db.cursor() as cursor:
        cursor.executemany("insert into reference_sprites (id, png) values (%s, %s)", rows)
print(f"Loaded {len(rows)} sprites.")
