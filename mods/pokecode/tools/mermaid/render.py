import argparse
import base64
import contextlib
import fcntl
import hashlib
import json
import os
import re
import shutil
import signal
import sys
import tempfile
import time

from cdpchrome import LIB_SHA384, PROFILE_PREFIX, RENDER_JS, Chrome

MAX_ITEMS = 12
MAX_SOURCE = 50000
MAX_JOB_BYTES = 2000000
MAX_DEADLINE = 40
MAX_LOCK_WAIT = 20
STALE_SECONDS = 600
KEY = re.compile(r"[0-9a-f]{16}")
TRANSIENT = ("busy", "timeout", "render", "library", "no-chrome")
THEMES = ("default", "dark", "paper")
PAPER_VARS = ("ink", "fill", "line")
HEX = re.compile(r"#[0-9a-f]{6}")
CONTROL = re.compile(r"[\x00-\x09\x0b-\x1f\x7f]")


class Deadline(Exception):
    pass


def on_alarm(_signum, _frame):
    raise Deadline()


def clean(text):
    return CONTROL.sub("", str(text))[:300]


def put(path, data):
    temp = path + ".tmp"
    with open(temp, "wb") as handle:
        handle.write(data)
    os.replace(temp, path)


def put_json(out, key, value):
    put(os.path.join(out, key + ".json"), json.dumps(value).encode())


def has_picture(out, key):
    try:
        with open(os.path.join(out, key + ".json"), "r", encoding="utf-8") as handle:
            found = json.load(handle)
    except (OSError, ValueError):
        return False
    return isinstance(found, dict) and all(
        isinstance(found.get(side), (int, float)) for side in ("w", "h")
    )


def put_error(out, item, message):
    key = item["key"]
    if message in TRANSIENT and has_picture(out, key):
        return
    with contextlib.suppress(FileNotFoundError):
        os.remove(os.path.join(out, key + ".png"))
    put_json(out, key, {"error": clean(message), "hash": item["hash"]})


def fail_all(out, items, message):
    for item in items:
        put_error(out, item, message)


def valid_item(item):
    if not isinstance(item, dict):
        return False
    key, source = item.get("key"), item.get("source")
    if not isinstance(key, str) or not KEY.fullmatch(key):
        return False
    return isinstance(source, str) and len(source) <= MAX_SOURCE


def valid_vars(theme, found):
    if theme != "paper":
        return found is None
    if not isinstance(found, dict) or set(found) != set(PAPER_VARS):
        return False
    return all(isinstance(value, str) and HEX.fullmatch(value) for value in found.values())


def theme_tag(job):
    if job["theme"] != "paper":
        return job["theme"]
    return "paper:" + ":".join(job["vars"][name] for name in PAPER_VARS)


def digest(tag, source):
    return hashlib.sha256((tag + source).encode("utf-8", "surrogatepass")).hexdigest()


def load_job(path):
    try:
        if os.path.getsize(path) > MAX_JOB_BYTES:
            return None
        with open(path, "r", encoding="utf-8") as handle:
            job = json.load(handle)
    except (OSError, ValueError):
        return None
    if not isinstance(job, dict) or job.get("theme") not in THEMES:
        return None
    if not valid_vars(job["theme"], job.get("vars")):
        return None
    items = job.get("items")
    if not isinstance(items, list) or not 1 <= len(items) <= MAX_ITEMS:
        return None
    if not all(valid_item(item) for item in items):
        return None
    if len({item["key"] for item in items}) != len(items):
        return None
    tag = theme_tag(job)
    for item in items:
        item["hash"] = digest(tag, item["source"])
    return job


def library_text(path):
    try:
        with open(path, "rb") as handle:
            data = handle.read()
    except OSError:
        return None
    digest = base64.b64encode(hashlib.sha384(data).digest()).decode()
    if digest != LIB_SHA384:
        return None
    return data.decode("utf-8")


def first_existing(paths):
    for path in paths:
        path = os.path.expanduser(path)
        if os.path.isfile(path) and os.access(path, os.X_OK):
            return path
    return None


def sweep_profiles():
    root = tempfile.gettempdir()
    cutoff = time.time() - STALE_SECONDS
    for name in os.listdir(root):
        path = os.path.join(root, name)
        if not name.startswith(PROFILE_PREFIX) or not os.path.isdir(path):
            continue
        with contextlib.suppress(OSError):
            if os.path.getmtime(path) < cutoff:
                shutil.rmtree(path, ignore_errors=True)


@contextlib.contextmanager
def machine_lock(out, wait):
    with open(os.path.join(out, ".render.lock"), "w") as handle:
        give_up = time.time() + wait
        held = False
        while not held:
            try:
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
                held = True
            except OSError:
                if time.time() >= give_up:
                    break
                time.sleep(0.2)
        yield held


def render_item(page, out, number, item):
    key = item["key"]
    result = page.invoke(RENDER_JS, [item["source"], number])
    if not isinstance(result, dict) or not result.get("ok"):
        message = "render"
        if isinstance(result, dict):
            message = result.get("error", "render")
        put_error(out, item, message)
        return
    width, height = max(1.0, result["w"]), max(1.0, result["h"])
    png, scale = page.capture(width, height)
    put(os.path.join(out, key + ".png"), png)
    size = {"w": round(width * scale), "h": round(height * scale), "hash": item["hash"]}
    put_json(out, key, size)


def run_job(job, out, library, chrome, deadline):
    finished = set()
    reason = "render"
    signal.signal(signal.SIGALRM, on_alarm)
    signal.alarm(deadline)
    try:
        with Chrome(chrome) as page:
            page.open_page(library, job["theme"], job.get("vars"))
            for number, item in enumerate(job["items"]):
                render_item(page, out, number, item)
                finished.add(item["key"])
    except Deadline:
        reason = "timeout"
    except Exception:
        reason = "render"
    finally:
        signal.alarm(0)
    for item in job["items"]:
        if item["key"] not in finished:
            put_error(out, item, reason)


def parse(argv):
    parser = argparse.ArgumentParser()
    parser.add_argument("--job", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--lib", required=True)
    parser.add_argument("--chrome", required=True)
    parser.add_argument("--deadline", type=int, default=MAX_DEADLINE)
    parser.add_argument("--lock-wait", type=int, default=MAX_LOCK_WAIT)
    return parser.parse_args(argv)


def main(argv):
    try:
        args = parse(argv)
    except SystemExit:
        return 2
    job = load_job(args.job)
    if job is None or not os.path.isdir(args.out):
        return 2
    items = job["items"]
    library = library_text(args.lib)
    if library is None:
        fail_all(args.out, items, "library")
        return 0
    chrome = first_existing(args.chrome.split(","))
    if chrome is None:
        fail_all(args.out, items, "no-chrome")
        return 3
    sweep_profiles()
    deadline = max(1, min(args.deadline, MAX_DEADLINE))
    with machine_lock(args.out, max(0, min(args.lock_wait, MAX_LOCK_WAIT))) as held:
        if not held:
            fail_all(args.out, items, "busy")
            return 0
        run_job(job, args.out, library, chrome, deadline)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
