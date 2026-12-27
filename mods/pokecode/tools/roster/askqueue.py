import json
import re
import secrets
from datetime import datetime, timezone

import trainer_overrides as store
from common import STATE

ROOT = STATE / "roster-requests"
QUEUE = "requests.jsonl"
STATUS = "status"
FIELDS = ("art", "sprite", "comment")
OPEN = "open"
STATES = (OPEN, "working", "done", "needs you")
WAITING = (OPEN, "working")
ID = re.compile(r"^[0-9]{8}T[0-9]{12}-[0-9a-f]{6}$")
NOTE_LIMIT = 300


def new_id():
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%f") + "-" + secrets.token_hex(3)


def make(trainer, field, text, reason=None):
    entry = {
        "id": new_id(),
        "trainer": {"id": trainer["id"], "name": trainer["name"], "group": trainer["group"]},
        "field": field,
        "text": text,
        "time": store.now(),
        "status": OPEN,
    }
    if reason:
        entry["reason"] = reason
    return entry


def append(entry, root=None):
    path = (root or ROOT) / QUEUE
    kept = path.read_bytes() if path.is_file() else b""
    if kept and not kept.endswith(b"\n"):
        kept += b"\n"
    store.write_atomic(path, kept + json.dumps(entry, separators=(",", ":")).encode("utf-8") + b"\n")


def valid(entry):
    return (
        isinstance(entry, dict)
        and isinstance(entry.get("id"), str)
        and bool(ID.match(entry["id"]))
        and isinstance(entry.get("trainer"), dict)
        and isinstance(entry["trainer"].get("id"), str)
        and entry.get("field") in FIELDS
        and isinstance(entry.get("text"), str)
    )


def read_queue(root=None):
    path = (root or ROOT) / QUEUE
    if not path.is_file():
        return []
    found = []
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        if valid(entry):
            found.append(entry)
    return found


def read_status(ident, root=None):
    path = (root or ROOT) / STATUS / f"{ident}.json"
    try:
        answer = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(answer, dict) or answer.get("status") not in STATES:
        return None
    note = answer.get("note")
    stamp = answer.get("time")
    return {
        "status": answer["status"],
        "note": note.strip()[:NOTE_LIMIT] if isinstance(note, str) else "",
        "updated": stamp if isinstance(stamp, str) else None,
    }


def merged(root=None):
    found = []
    for entry in read_queue(root):
        answer = read_status(entry["id"], root) or {"status": OPEN, "note": "", "updated": None}
        found.append({**entry, **answer})
    return found


def listing(root=None):
    found = merged(root)
    return {"requests": found, "waiting": sum(1 for entry in found if entry["status"] in WAITING)}
