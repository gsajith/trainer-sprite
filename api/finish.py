"""POST /api/finish with a raw picture as the body: the trainer sprite and its scaled copy, as JSON.

A picture of two to four people says how many: /api/finish?people=3.

Vercel runs this file beside the Next.js site. Only the site's own server may call it (lib/finish.ts), as every call
costs processor time. The work is finish() in scripts/spike/finish.py. Nothing is stored, and no part of a picture is logged.
"""
import base64, resource, sys, threading, time
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts/spike"))
from clean_group import MOST_PEOPLE
from finish import Refused, finish
from served import MOST_BYTES, ServerOnly

ONE_AT_A_TIME = threading.Lock()  # requests can share an instance, and two large pictures its memory
MOST_WAIT = 20  # seconds for the lock. The slowest pictures found take 24, or 31 for several people, and vercel.json stops a request at 60


class handler(ServerOnly):
    purpose = "finish"

    def answer(self, raw):
        people = parse_qs(urlsplit(self.path).query, keep_blank_values=True).get("people", ["1"])
        if people not in [[str(count)] for count in range(1, MOST_PEOPLE + 1)]:
            return 400, {"error": "a wrong number of people"}
        if not ONE_AT_A_TIME.acquire(timeout=MOST_WAIT):
            return 503, {"error": "busy"}
        try:
            start = time.perf_counter()
            try:
                made = finish(raw, "trainer", int(people[0]))
            except Refused as why:
                return 422, {"error": str(why)}
            except Exception as error:  # its message could hold something of the picture
                print("finish failed:", type(error).__name__, file=sys.stderr)
                return 500, {"error": "the cleanup failed"}
            seconds = round(time.perf_counter() - start, 2)
        finally:
            ONE_AT_A_TIME.release()
        peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // (1 << 20 if sys.platform == "darwin" else 1 << 10)
        print(f"finish: {seconds} s, {peak} MB at most since the start")
        return 200, {"sprite": base64.b64encode(made.sprite).decode(), "scaled": base64.b64encode(made.scaled).decode(),
                     "figure": made.figure, "problem": made.problem, "seconds": seconds, "peakMegabytes": peak}
