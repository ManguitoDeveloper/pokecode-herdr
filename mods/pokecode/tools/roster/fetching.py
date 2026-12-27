import http.client
import ipaddress
import re
import socket
import time
from html.parser import HTMLParser
from io import BytesIO
from pathlib import Path
from typing import NamedTuple, Optional
from urllib.parse import parse_qs, urlencode, urljoin, urlsplit, urlunsplit

from PIL import Image

MAX_BYTES = 10 * 1024 * 1024
MAX_PAGE_BYTES = 2 * 1024 * 1024
MAX_REDIRECTS = 3
TIMEOUT = 15
MAX_PIXELS = 40_000_000
PEEK_BYTES = 64 * 1024
FORMATS = ("PNG", "JPEG", "GIF", "WEBP")
REDIRECTS = (301, 302, 303, 307, 308)
DENIED = (401, 403)
THROTTLED = (429, 503)
CHALLENGE_MARKS = (b"just a moment", b"cf-chl", b"challenge-platform", b"attention required")
SCHEME = re.compile(r"^[a-z][a-z0-9+.-]*://", re.IGNORECASE)
SPACE = re.compile(r"\s")
IMAGE_SUFFIXES = (".png", ".jpg", ".jpeg", ".gif", ".webp")
HEADERS = {"User-Agent": "pokecode-roster-editor/1.0", "Accept": "image/png,image/*;q=0.9,text/html;q=0.8"}
BLOCKED = "this site blocks downloads, save the image and drop it here instead"


class FetchError(Exception):
    pass


class Blocked(FetchError):
    pass


class Loaded(NamedTuple):
    image: Image.Image
    source: Optional[str]
    name: Optional[str]


class OgImage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.found = None

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == "meta" and self.found is None and values.get("property") == "og:image" and values.get("content"):
            self.found = values["content"]


def og_image(page):
    parser = OgImage()
    parser.feed(page)
    return parser.found


def full_image_url(found):
    parts = urlsplit(found)
    head, marker, _ = parts.path.partition("/v1/")
    if not marker:
        return found
    tokens = parse_qs(parts.query).get("token")
    query = urlencode({"token": tokens[0]}) if tokens else ""
    return urlunsplit((parts.scheme, parts.netloc, head, query, ""))


def is_art_page(url):
    parts = urlsplit(url)
    host = parts.hostname or ""
    return (host == "deviantart.com" or host.endswith(".deviantart.com")) and "/art/" in parts.path


def is_local_file(text):
    try:
        return Path(text).expanduser().is_file()
    except (OSError, ValueError):
        return False


def link_kind(text):
    if SPACE.search(text):
        return "text"
    try:
        parts = urlsplit(text)
        host = parts.hostname
    except ValueError:
        return "text"
    if parts.scheme.lower() not in ("http", "https") or not host:
        return "text"
    if is_art_page(text):
        return "art-page"
    if parts.path.lower().endswith(IMAGE_SUFFIXES):
        return "image-link"
    return "link"


def classify(text):
    text = text.strip()
    if SCHEME.match(text):
        return link_kind(text)
    if is_local_file(text):
        return "local-path"
    return "text"


def parse(url):
    parts = urlsplit(url.strip())
    if parts.scheme not in ("http", "https"):
        raise FetchError("only http and https links work")
    if not parts.hostname:
        raise FetchError("that link has no host")
    if parts.username or parts.password:
        raise FetchError("links with a login are refused")
    try:
        parts.port
    except ValueError:
        raise FetchError("that link has a bad port")
    return parts


def public(address):
    return ipaddress.ip_address(address.split("%")[0]).is_global


def ensure_public(host, port):
    try:
        found = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except OSError:
        raise FetchError("that host could not be found")
    if not found or not all(public(item[4][0]) for item in found):
        raise FetchError("that address is not on the public internet")


def too_big():
    return FetchError(f"the image is bigger than {MAX_BYTES // (1024 * 1024)} MB")


def read_capped(response, limit, deadline):
    declared = response.headers.get("Content-Length", "")
    if declared.isdigit() and int(declared) > limit:
        raise too_big()
    chunks, size = [], 0
    while True:
        chunk = response.read(65536)
        if not chunk:
            return b"".join(chunks)
        size += len(chunk)
        if size > limit:
            raise too_big()
        if time.monotonic() > deadline:
            raise FetchError("the download took too long")
        chunks.append(chunk)


def refused(status, headers, body):
    if status in DENIED:
        return True
    served_by = headers.get("Server", "").lower()
    challenged = headers.get("cf-mitigated", "").lower() == "challenge" or "cloudflare" in served_by
    return status in THROTTLED and (challenged or looks_like_challenge(body))


def looks_like_challenge(body):
    head = body[:PEEK_BYTES].lower()
    return any(mark in head for mark in CHALLENGE_MARKS)


def request(parts, limit, deadline):
    port = parts.port or (443 if parts.scheme == "https" else 80)
    ensure_public(parts.hostname, port)
    factory = http.client.HTTPSConnection if parts.scheme == "https" else http.client.HTTPConnection
    connection = factory(parts.hostname, port, timeout=TIMEOUT)
    target = urlunsplit(("", "", parts.path or "/", parts.query, ""))
    try:
        connection.request("GET", target, headers=HEADERS)
        response = connection.getresponse()
        if response.status == 200:
            return response.status, response.headers, read_capped(response, limit, deadline)
        return response.status, response.headers, response.read(PEEK_BYTES)
    finally:
        connection.close()


def get(url, limit):
    deadline = time.monotonic() + TIMEOUT
    for _ in range(MAX_REDIRECTS + 1):
        try:
            status, headers, body = request(parse(url), limit, deadline)
        except (OSError, http.client.HTTPException) as error:
            raise FetchError(f"the download failed ({type(error).__name__})")
        if status in REDIRECTS:
            location = headers.get("Location")
            if not location:
                raise FetchError("the site redirected without saying where")
            url = urljoin(url, location)
            continue
        if refused(status, headers, body):
            raise Blocked(BLOCKED)
        if status != 200:
            raise FetchError(f"the site answered {status}")
        return body
    raise FetchError(f"the link redirects more than {MAX_REDIRECTS} times")


def decode(data):
    if len(data) > MAX_BYTES:
        raise too_big()
    try:
        with Image.open(BytesIO(data)) as probe:
            if probe.format not in FORMATS:
                raise FetchError("that file is not a PNG, JPEG, GIF or WEBP image")
            if probe.width * probe.height > MAX_PIXELS:
                raise FetchError("that image has too many pixels")
            probe.load()
            return probe.convert("RGBA")
    except (OSError, SyntaxError, ValueError, Image.DecompressionBombError):
        if looks_like_challenge(data):
            raise Blocked(BLOCKED)
        raise FetchError("that is not an image Pillow can read")


def download(url):
    if is_art_page(url):
        found = og_image(get(url, MAX_PAGE_BYTES).decode("utf-8", "replace"))
        if found is None:
            raise FetchError("that page names no image")
        url = full_image_url(found)
    return decode(get(url, MAX_BYTES))


def read_local(text):
    path = Path(text).expanduser()
    if not path.is_file():
        raise FetchError("that file path does not exist")
    if path.stat().st_size > MAX_BYTES:
        raise too_big()
    return decode(path.read_bytes())


def load(text):
    text = text.strip()
    if not text:
        raise FetchError("paste a link or a file path first")
    if SCHEME.match(text):
        return Loaded(download(text), text, None)
    return Loaded(read_local(text), None, Path(text).name)
