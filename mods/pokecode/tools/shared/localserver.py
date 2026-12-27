import hmac
import json
import secrets
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOST = "127.0.0.1"
FETCH_SITES = ("same-origin", "none")
POLICY = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"


class Rejected(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


class GuardedHandler(BaseHTTPRequestHandler):
    timeout = 10
    token_header = "X-Local-Token"
    body_limit = 256 * 1024
    reported = (OSError,)

    def log_message(self, *args):
        return

    def allowed_host(self):
        port = self.server.server_address[1]
        return self.headers.get("Host") in (f"{HOST}:{port}", f"localhost:{port}")

    def allowed_origin(self):
        origin = self.headers.get("Origin")
        port = self.server.server_address[1]
        return origin is None or origin in (f"http://{HOST}:{port}", f"http://localhost:{port}")

    def allowed_site(self):
        return self.headers.get("Sec-Fetch-Site", "same-origin") in FETCH_SITES

    def allowed_token(self, path):
        if not path.startswith("/api/"):
            return True
        return hmac.compare_digest(self.headers.get(self.token_header, "").encode("utf-8"), self.server.token.encode("utf-8"))

    def reply(self, status, body, kind):
        try:
            self.send_response(status)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Content-Security-Policy", POLICY)
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            return

    def reply_json(self, status, payload):
        self.reply(status, json.dumps(payload, separators=(",", ":")).encode("utf-8"), "application/json")

    def guarded(self, action):
        path = self.path.split("?", 1)[0]
        if not (self.allowed_host() and self.allowed_origin() and self.allowed_site() and self.allowed_token(path)):
            return self.reply_json(403, {"error": "request refused"})
        try:
            kind, body, status = action()
        except Rejected as error:
            return self.reply_json(error.status, {"error": str(error)})
        except self.reported as error:
            return self.reply_json(500, {"error": str(error) or type(error).__name__})
        except ValueError:
            return self.reply_json(500, {"error": "data file could not be read"})
        self.reply(status, body, kind)

    def do_GET(self):
        self.guarded(self.fetch)

    def do_POST(self):
        self.guarded(self.submit)

    def json(self, payload):
        return "application/json", json.dumps(payload, separators=(",", ":")).encode("utf-8"), 200

    def read_body(self, limit=None):
        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise Rejected("bad Content-Length")
        if size < 0 or size > (limit or self.body_limit):
            raise Rejected("body too large", 413)
        return self.rfile.read(size)

    def read_json(self):
        raw = self.read_body()
        if not raw:
            return {}
        try:
            return json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise Rejected("body is not valid JSON")


def make_server(handler, project, port=0, token=None):
    server = ThreadingHTTPServer((HOST, port), handler)
    server.project = project
    server.token = token or secrets.token_urlsafe(24)
    return server
