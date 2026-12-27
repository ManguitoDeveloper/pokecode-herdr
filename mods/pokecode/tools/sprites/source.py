import difflib
import re
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request

from common import CACHE, normalize

USER_AGENT = "pokecode-sprites"
RAW = "https://raw.githubusercontent.com"
LIMITS = {".xml": 256 * 1024, ".txt": 256 * 1024, ".png": 4 * 1024 * 1024, ".json": 16 * 1024 * 1024, ".ttf": 1024 * 1024}
DEFAULT_LIMIT = 1024 * 1024
ATTEMPTS = 3
TIMEOUT = 30
SHA = re.compile(r"^[0-9a-f]{40}$")


class FetchError(Exception):
    pass


def resolve_ref(repo, ref):
    if SHA.match(ref):
        return ref
    out = subprocess.run(["git", "ls-remote", f"https://github.com/{repo}", ref], capture_output=True, text=True, timeout=60, check=True).stdout
    found = out.split()[:1]
    if not found:
        raise FetchError(f"{repo}: cannot resolve {ref}")
    raise FetchError(f"{repo}: {ref} is a branch; pin config ref to {found[0]}")


def download(url, limit):
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
        data = response.read(limit + 1)
    if len(data) > limit:
        raise FetchError(f"{url}: larger than {limit} bytes")
    return data


def retry_delay(error, attempt):
    header = error.headers.get("Retry-After") if isinstance(error, urllib.error.HTTPError) else None
    if header and header.isdigit():
        return min(int(header), 30)
    return 2**attempt


class Repo:
    def __init__(self, name, ref):
        self.name = name
        self.ref = resolve_ref(name, ref)
        self.root = CACHE / name.split("/")[1].lower() / self.ref

    def url(self, path):
        return f"{RAW}/{self.name}/{self.ref}/{urllib.parse.quote(path, safe='/')}"

    def get(self, path):
        dest = self.root / path
        marker = dest.with_name(dest.name + ".missing")
        if dest.exists():
            return dest
        if marker.exists():
            return None
        limit = LIMITS.get(dest.suffix.lower(), DEFAULT_LIMIT)
        for attempt in range(ATTEMPTS):
            try:
                data = download(self.url(path), limit)
            except urllib.error.HTTPError as error:
                if error.code == 404:
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    marker.touch()
                    return None
                if attempt == ATTEMPTS - 1:
                    raise FetchError(f"{path}: HTTP {error.code}") from error
                time.sleep(retry_delay(error, attempt))
            except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
                if attempt == ATTEMPTS - 1:
                    raise FetchError(f"{path}: {error}") from error
                time.sleep(retry_delay(error, attempt))
            else:
                dest.parent.mkdir(parents=True, exist_ok=True)
                temp = dest.with_name(dest.name + ".part")
                temp.write_bytes(data)
                temp.replace(dest)
                return dest
        return None

    def require(self, path):
        found = self.get(path)
        if found is None:
            raise FetchError(f"{path}: not found at {self.ref[:8]}")
        return found


def closest(name, choices):
    return difflib.get_close_matches(normalize(name), choices, n=3, cutoff=0.0)
