# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "requests", "psycopg[binary]"]
# ///
"""Load what the image model gets beside a photo into the database DATABASE_URL names, replacing what is there:
the example sheet and the grey mannequin of every kept sprite.

  vercel env run -e development -- uv run --managed-python --python 3.12 \
      scripts/load-drawing-pictures.py "<sprite folder>" [--yes]

The folder is the one of the local test flow, with examples/pairs/trainer/ and style/mannequins-all/kept/. Load again
after a change to the pairs, the kept mannequins or generate.py's PAIRS, PAIR_CELL or SCALE. It prints the host it
writes to. Any host but the dev database's needs --yes. Read that line, as load-reference-sprites.py says.
"""
import argparse, os, re, sys
from pathlib import Path

import psycopg

from which_database import checked_host

sys.path.insert(0, str(Path(__file__).parent / "spike"))
import generate as g

MODEL = "openai/gpt-image-2.6-sunburst"  # the site's, whose sheet has a size of its own

p = argparse.ArgumentParser()
p.add_argument("folder", type=Path)
p.add_argument("--yes", action="store_true", help="write to a database that isn't the dev one")
args = p.parse_args()

host = checked_host(args.yes)
sheet = g.png_bytes(g.pair_sheet(args.folder / "examples/pairs/trainer", "trainer", g.SCALE["trainer", MODEL]))
kept = {file.stem: file.read_bytes() for file in (args.folder / "style/mannequins-all/kept").glob("*.png") if re.fullmatch(r"\d+\.\d+", file.stem)}
with psycopg.connect(os.environ["DATABASE_URL"]) as db:  # one transaction: all of them or none
    db.execute("delete from drawing_pictures")
    with db.cursor() as cursor:
        cursor.executemany("insert into drawing_pictures (name, png) values (%s, %s)", [("sheet", sheet), *kept.items()])
    without = db.execute("select count(*) from reference_sprites where kept and id not in (select name from drawing_pictures)").fetchone()[0]
print(f"Loaded the example sheet, {len(sheet) // 1000} KB, and {len(kept)} mannequins into {host}.")
if without:
    sys.exit(f"{without} kept sprites have no mannequin here, and a photo that matches one gets no sprite.")
