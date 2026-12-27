"""POST /api/finish with a raw picture as the body: the trainer sprite and its scaled copy, as JSON.

Vercel runs this file beside the Next.js site. Only the site's own server may call it (lib/finish.ts), as every call
costs processor time. The work is finish() in scripts/spike/finish.py. Nothing is stored, and no part of a picture is logged.
"""
import base64, hashlib, hmac, json, os, resource, sys, threading, time
from http.server import BaseHTTPRequestHandler
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts/spike"))
from finish import Refused, finish

MOST_BYTES = 4_500_000  # Vercel's own limit on a request
ONE_AT_A_TIME = threading.Lock()  # requests can share an instance, and two large pictures its memory
MOST_WAIT = 20  # seconds for the lock. The slowest pictures found take 24, and vercel.json stops a request at 60


def token():
    """As finishToken in lib/access.ts. None while the key isn't set, and then nobody may call."""
    key = os.environ.get("TYPESAFE_API_KEY")
    return key and hmac.new(key.encode(), b"finish:server", hashlib.sha256).hexdigest()


class handler(BaseHTTPRequestHandler):
    timeout = 30  # seconds to wait for the rest of a body

    def do_POST(self):
        self.close_connection = True  # a refused body is left unread
        expected, sent = token(), self.headers.get("Authorization", "")
        if not expected or not hmac.compare_digest(sent.encode(), f"Bearer {expected}".encode()):
            return self.reply(401, {"error": "not allowed"})
        length = self.headers.get("Content-Length", "")
        if not (length.isascii() and length.isdigit()):
            return self.reply(411, {"error": "no length"})
        if int(length) > MOST_BYTES:
            return self.reply(413, {"error": "too large"})
        raw = self.rfile.read(int(length))
        if not ONE_AT_A_TIME.acquire(timeout=MOST_WAIT):
            return self.reply(503, {"error": "busy"})
        try:
            start = time.perf_counter()
            try:
                made = finish(raw, "trainer")
            except Refused as why:
                return self.reply(422, {"error": str(why)})
            except Exception as error:  # its message could hold something of the picture
                print("finish failed:", type(error).__name__, file=sys.stderr)
                return self.reply(500, {"error": "the cleanup failed"})
            seconds = round(time.perf_counter() - start, 2)
        finally:
            ONE_AT_A_TIME.release()
        peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // (1 << 20 if sys.platform == "darwin" else 1 << 10)
        print(f"finish: {seconds} s, {peak} MB at most since the start")
        self.reply(200, {"sprite": base64.b64encode(made.sprite).decode(), "scaled": base64.b64encode(made.scaled).decode(),
                         "figure": made.figure, "problem": made.problem, "seconds": seconds, "peakMegabytes": peak})

    def reply(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *_):
        pass
