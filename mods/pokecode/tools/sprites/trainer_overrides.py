import hashlib
import json
import os
import re
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import NamedTuple, Optional

from common import STATE

ROOT = STATE / "roster-overrides"
INDEX = "overrides.json"
META = "meta.json"
UNDO = "undo"
UNDO_DEPTH = 10
FILES = {"art": "art.png", "sheet": "sheet.png"}
IDENT = re.compile(r"^[a-z0-9_]+$")


class Override(NamedTuple):
    art: Optional[Path]
    sheet: Optional[Path]
    default_walker: bool
    meta: dict


def write_atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(path.name + ".part")
    temp.write_bytes(data)
    os.replace(temp, path)


def write_json(path, payload):
    write_atomic(path, (json.dumps(payload, separators=(",", ":")) + "\n").encode("utf-8"))


def read_json(path, fallback):
    if not path.is_file():
        return fallback
    return json.loads(path.read_text(encoding="utf-8"))


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def folder_of(ident, root=None):
    if not IDENT.match(ident):
        raise ValueError(f"bad trainer id {ident}")
    return (root or ROOT) / ident


def read_meta(ident, root=None):
    return read_json(folder_of(ident, root) / META, {})


def find(ident, root=None):
    folder = folder_of(ident, root)
    meta = read_json(folder / META, {})
    art = folder / FILES["art"] if "art" in meta and (folder / FILES["art"]).is_file() else None
    sheet = folder / FILES["sheet"] if "sheet" in meta and (folder / FILES["sheet"]).is_file() else None
    default_walker = bool(meta.get("default_walker")) and sheet is None
    if art is None and sheet is None and not default_walker:
        return None
    return Override(art, sheet, default_walker, meta)


def digest_of(ident, root=None):
    chosen = find(ident, root)
    if chosen is None:
        return ""
    parts = [chosen.art.read_bytes() if chosen.art else b"", chosen.sheet.read_bytes() if chosen.sheet else b"", str(chosen.default_walker)]
    return hashlib.sha256(b"\0".join(part if isinstance(part, bytes) else part.encode("utf-8") for part in parts)).hexdigest()


def read_index(root=None):
    return read_json((root or ROOT) / INDEX, {})


def entry_of(ident, root, applied):
    chosen = find(ident, root)
    meta = chosen.meta if chosen else {}
    kinds = [kind for kind in FILES if chosen and getattr(chosen, kind)]
    times = [meta[kind]["time"] for kind in kinds] + [meta.get("time", "")]
    return {
        "art": "art" in kinds,
        "sheet": "sheet" in kinds,
        "default_walker": bool(chosen and chosen.default_walker),
        "sources": {kind: meta[kind].get("source") for kind in kinds},
        "time": max(times),
        "digest": digest_of(ident, root),
        "applied": applied,
    }


def refresh(ident, root=None, applied=None):
    root = root or ROOT
    index = read_index(root)
    previous = index.get(ident, {}).get("applied", "") if applied is None else applied
    entry = entry_of(ident, root, previous)
    if entry["digest"] == "" and entry["applied"] == "":
        index.pop(ident, None)
    else:
        index[ident] = entry
    write_json(root / INDEX, index)
    return index.get(ident)


def pending(root=None):
    return sorted(ident for ident, entry in read_index(root).items() if entry["digest"] != entry["applied"])


def snapshot(ident, root=None):
    folder = folder_of(ident, root)
    stacked = sorted(int(path.name) for path in (folder / UNDO).glob("*")) if (folder / UNDO).is_dir() else []
    target = folder / UNDO / str(stacked[-1] + 1 if stacked else 1)
    target.mkdir(parents=True)
    for name in (META, *FILES.values()):
        if (folder / name).is_file():
            shutil.copy2(folder / name, target / name)
    for old in stacked[: max(0, len(stacked) + 1 - UNDO_DEPTH)]:
        shutil.rmtree(folder / UNDO / str(old), ignore_errors=True)


def wipe(folder):
    for name in (META, *FILES.values()):
        (folder / name).unlink(missing_ok=True)


def store(ident, kind, data, source, name=None, root=None):
    folder = folder_of(ident, root)
    snapshot(ident, root)
    meta = read_json(folder / META, {})
    meta[kind] = {"source": source, "name": name, "time": now()}
    if kind == "sheet":
        meta.pop("default_walker", None)
    write_atomic(folder / FILES[kind], data)
    write_json(folder / META, meta)
    return refresh(ident, root)


def use_default_walker(ident, root=None):
    folder = folder_of(ident, root)
    snapshot(ident, root)
    meta = read_json(folder / META, {})
    meta.pop("sheet", None)
    meta["default_walker"] = True
    meta["time"] = now()
    (folder / FILES["sheet"]).unlink(missing_ok=True)
    write_json(folder / META, meta)
    return refresh(ident, root)


def clear(ident, root=None):
    folder = folder_of(ident, root)
    if find(ident, root) is not None:
        snapshot(ident, root)
    wipe(folder)
    return refresh(ident, root)


def undo(ident, root=None):
    folder = folder_of(ident, root)
    stacked = sorted(int(path.name) for path in (folder / UNDO).glob("*")) if (folder / UNDO).is_dir() else []
    if not stacked:
        raise ValueError("nothing to undo")
    top = folder / UNDO / str(stacked[-1])
    wipe(folder)
    for item in top.iterdir():
        shutil.copy2(item, folder / item.name)
    shutil.rmtree(top)
    return refresh(ident, root)


def undoable(ident, root=None):
    folder = folder_of(ident, root)
    return (folder / UNDO).is_dir() and any((folder / UNDO).iterdir())


def mark_applied(ident, root=None):
    folder = folder_of(ident, root)
    shutil.rmtree(folder / UNDO, ignore_errors=True)
    entry = refresh(ident, root, applied=digest_of(ident, root))
    if entry is None:
        shutil.rmtree(folder, ignore_errors=True)
    return entry
