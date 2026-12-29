"""POST /api/draw with a photo, the pictures that go with it and how many people to draw, one unless said, as JSON: the raw
picture of the sprite and its cost. For five or more that is the word "more", and the reply says how many were counted.

Vercel runs this file beside the Next.js site. Only the site's own server may call it (lib/draw.ts), as every call spends
money. The work is draw() in scripts/spike/draw.py, with the prompts and calls of the local test flow. It has no lock, so
visitors don't wait for each other. Nothing is stored, and no part of a photo, a prompt or a reply is logged.
"""
import base64, json, os, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts/spike"))
import generate
from draw import MayBePaid, draw
from served import ServerOnly

generate.TIMEOUT = 90  # seconds for each of the two calls, so both fit in this function's maxDuration in vercel.json


class handler(ServerOnly):
    purpose = "draw"

    def answer(self, body):
        if not os.environ.get("AI_GATEWAY_TOKEN"):
            return 503, {"error": "no provider key"}
        try:
            asked = json.loads(body)
            pictures = [base64.b64decode(asked[name], validate=True) for name in ("photo", "sheet", "mannequin")]
            made = draw(asked["model"], *pictures, asked.get("people", 1))
        except MayBePaid as error:  # without a cost, so the site counts the most it could be. The message is the name of what broke
            print("draw failed after a call:", error, file=sys.stderr)
            return 500, {"error": "the drawing failed"}
        except Exception as error:  # its message could hold something of the photo. Nothing was paid
            print("draw failed:", type(error).__name__, file=sys.stderr)
            return 500, {"error": "the drawing failed", "cost": 0}
        print(f"draw: {made.problem or 'drawn'}, provider {made.status}, ${made.cost:.4f}, {made.seconds} s")
        if made.problem:
            return 502, {"error": made.problem, "cost": made.cost}
        counted = {"people": made.people} if made.people else {}
        return 200, {"raw": base64.b64encode(made.raw).decode(), "cost": made.cost} | counted
