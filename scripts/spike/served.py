"""What the site's Python functions (api/*.py) share: only the site's own server may call them, and nothing they get is logged."""
import hashlib, hmac, json, os
from http.server import BaseHTTPRequestHandler

MOST_BYTES = 4_500_000  # Vercel's own limit on a request


def token(purpose):
    """As functionToken in lib/access.ts. None while the key isn't set, and then nobody may call."""
    key = os.environ.get("TYPESAFE_API_KEY")
    return key and hmac.new(key.encode(), f"{purpose}:server".encode(), hashlib.sha256).hexdigest()


class ServerOnly(BaseHTTPRequestHandler):
    """Hands the body to answer(), which a function adds: bytes to a status and what to say as JSON."""
    timeout = 30  # seconds to wait for the rest of a body
    purpose = None  # the function's name, so one function's key doesn't open another

    def do_POST(self):
        self.close_connection = True  # a refused body is left unread
        expected, sent = token(self.purpose), self.headers.get("Authorization", "")
        if not expected or not hmac.compare_digest(sent.encode(), f"Bearer {expected}".encode()):
            return self.reply(401, {"error": "not allowed"})
        length = self.headers.get("Content-Length", "")
        if not (length.isascii() and length.isdigit()):
            return self.reply(411, {"error": "no length"})
        if int(length) > MOST_BYTES:
            return self.reply(413, {"error": "too large"})
        self.reply(*self.answer(self.rfile.read(int(length))))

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
