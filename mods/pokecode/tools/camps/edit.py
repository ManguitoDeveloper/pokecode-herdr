import argparse
import copy
import json
import re
import subprocess
import sys
import threading
from pathlib import Path

HERE = Path(__file__).resolve().parent
for folder in (HERE.parent / "iberia", HERE.parent / "shared"):
    if str(folder) not in sys.path:
        sys.path.insert(0, str(folder))

import camp
import localserver
import merge
import overrides
from localserver import HOST, Rejected

MOD = HERE.parents[1]
PAGE = HERE / "editor.html"
BODY_LIMIT = 256 * 1024
TOKEN_HEADER = "X-Camp-Token"
CAMP_FIELDS = ("rect", "exit")
LIMITS = {"border": overrides.BORDER, "reach_min": overrides.REACH_MIN, "cells_min": camp.CELLS_MIN}
KEY = re.compile(r"^[a-z0-9-]+$")
ASSETS = {"img": "file", "over": "over", "thumb": "thumb"}
ROUTE = re.compile(r"^/(img|over|thumb)/([a-z0-9-]+)\.png$")
CAMP_ROUTE = re.compile(r"^/camp/([a-z0-9-]+)/([a-z0-9@-]+)\.png$")
CAMPS = "camps"
KITS = "kits.json"
GROUNDS = ".camp-grounds.json"
CHOICES = ".camps-choice.json"
DEFAULT_GROUND = "grass"
KIT_FIELDS = ("id", "name", "note", "ground", "bodies", "caps", "spots", "trainers", "exit", "shelters")


def read_json(path):
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def file_stamp(folder, field):
    paths = [Path(field) / "maps.json", *sorted(Path(folder).rglob("*"))]
    found = []
    for path in paths:
        try:
            info = path.lstat()
        except FileNotFoundError:
            continue
        found.append((str(path), info.st_ino, info.st_mtime_ns, info.st_size, info.st_mode))
    return tuple(found)


class Project:
    def __init__(self, folders, table_path, field):
        self.folders = folders
        self.table_path = Path(table_path)
        self.field = Path(field)
        self.lock = threading.Lock()
        self.bundle = (None, [], None)

    def checked_bundle(self, folder):
        stamp = file_stamp(folder, self.field)
        if stamp != self.bundle[0]:
            try:
                self.bundle = (stamp, merge.read_source(merge.CUSTOM, folder, self.field), None)
            except merge.MergeError as error:
                print(f"custom maps left out: {error}", file=sys.stderr)
                self.bundle = (stamp, [], str(error))
        return self.bundle

    def source_maps(self, name, folder):
        if name != merge.CUSTOM:
            return merge.read_source(name, folder, self.field)
        return copy.deepcopy(self.checked_bundle(folder)[1])

    def entries(self):
        found = {}
        for name, folder in self.folders.items():
            for entry in self.source_maps(name, folder):
                found[overrides.key_of(entry)] = (entry, Path(folder))
        return found

    def bundle_problem(self):
        folder = self.folders.get(merge.CUSTOM)
        return None if folder is None else self.checked_bundle(folder)[2]

    def gone(self):
        live = read_json(self.field / "maps.json").get("maps", [])
        found = {}
        for name, folder in self.folders.items():
            names = [entry.get("name") or Path(entry["file"]).stem for entry in live if entry.get("source") == name]
            if names and not (Path(folder) / merge.MANIFESTS[name]).is_file():
                found[name] = names
        return found

    def entry(self, key):
        found = self.entries().get(key)
        if found is None:
            raise Rejected(f"unknown map {key}", 404)
        return found

    def table(self):
        return overrides.read(self.table_path)

    def listing(self):
        table = self.table()
        return [
            {"key": key, "name": entry["name"], "source": entry["source"], "cols": entry["cols"], "rows": entry["rows"], "edited": key in table}
            for key, (entry, _) in self.entries().items()
        ]

    def ground_of(self, entry):
        grounds = read_json(self.field / GROUNDS).get("maps", {})
        name = grounds.get(entry["file"]) if isinstance(grounds, dict) else None
        return name if isinstance(name, str) else DEFAULT_GROUND

    def kits(self):
        data = read_json(self.field / CAMPS / KITS)
        found = [kit for kit in data.get("kits", []) if isinstance(kit, dict) and all(name in kit for name in KIT_FIELDS)]
        choice = read_json(self.field.parents[1] / CHOICES).get("default")
        ids = [kit["id"] for kit in found]
        shown = choice if choice in ids else (ids[0] if ids else None)
        return {"kits": [{name: kit[name] for name in KIT_FIELDS} for kit in found], "default": shown, "size": data.get("size", [12, 8])}

    def camp_image(self, folder, name):
        return self.field / CAMPS / folder / f"{name}.png"

    def detail(self, key):
        entry, _ = self.entry(key)
        return {
            "ground": self.ground_of(entry),
            "key": key,
            "name": entry["name"],
            "cols": entry["cols"],
            "rows": entry["rows"],
            "open": entry.get("open", entry["walk"]),
            "camp": entry["camp"],
            "over": bool(entry.get("over")),
            "override": self.table().get(key),
            "limits": LIMITS,
        }

    def asset(self, kind, key):
        entry, folder = self.entry(key)
        name = entry.get(ASSETS[kind])
        if not name:
            raise Rejected(f"{key} has no {kind} image", 404)
        return folder / name

    def compact(self, entry, stored):
        base = overrides.open_walk(entry)
        latest = {(x, y): state for x, y, state in stored.get("walk_patches", [])}
        kept = [[x, y, state] for (x, y), state in sorted(latest.items(), key=lambda pair: (pair[0][1], pair[0][0])) if bool(state) != bool(base[y, x])]
        compact = {}
        if stored.get("camp") is not None:
            compact["camp"] = {name: stored["camp"][name] for name in CAMP_FIELDS if stored["camp"].get(name) is not None}
        if kept:
            compact["walk_patches"] = kept
        return compact

    def save(self, key, body):
        entry, _ = self.entry(key)
        if not isinstance(body, dict):
            raise Rejected("save body must be an object")
        stored = {name: body[name] for name in ("camp", "walk_patches") if body.get(name) is not None}
        try:
            reached, spot, pockets = overrides.resolve(entry, stored)
        except overrides.OverrideError as error:
            raise Rejected(str(error)) from error
        stored = self.compact(entry, stored)
        with self.lock:
            table = self.table()
            if stored:
                table[key] = stored
            else:
                table.pop(key, None)
            overrides.write(table, self.table_path)
        return {"ok": True, "override": stored or None, "camp": spot, "pockets": pockets, "reached": int(reached.sum())}

    def reset(self, key):
        self.entry(key)
        with self.lock:
            table = self.table()
            table.pop(key, None)
            overrides.write(table, self.table_path)
        return {"ok": True}

    def apply(self):
        with self.lock:
            return self.merged()

    def merged(self):
        entries = self.entries()
        table = self.table()
        problem = self.bundle_problem()
        gone = self.gone()
        held = set(gone) | ({merge.CUSTOM} if problem else set())
        unread = [key for key in table if key.split("-", 1)[0] in held]
        skipped = [f"{name} maps kept as they were, {merge.MANIFESTS[name]} cannot be read: {', '.join(names)}" for name, names in gone.items()]
        for key, override in table.items():
            if key in unread:
                continue
            if key not in entries:
                skipped.append(f"{key}: map no longer exists")
                continue
            try:
                overrides.resolve(entries[key][0], override)
            except overrides.OverrideError as error:
                skipped.append(f"{key}: {error}")
        folders = dict(self.folders)
        applied = len(table) - len(skipped) + len(gone) - len(unread)
        extras = {k: v for k, v in folders.items() if k != merge.IBERIA}
        kept_as_is = lambda error: skipped.append(f"custom maps kept as they were: {error}")
        generated, imported = merge.apply(self.field, folders.get(merge.IBERIA), extras, self.table_path, kept_as_is, tuple(gone))
        return {"ok": True, "generated": generated, "imported": imported, "overrides": applied, "skipped": skipped}


class Handler(localserver.GuardedHandler):
    server_version = "camp-editor"
    token_header = TOKEN_HEADER
    body_limit = BODY_LIMIT
    reported = (overrides.OverrideError, OSError, merge.MergeError)

    def fetch(self):
        project = self.server.project
        path = self.path.split("?", 1)[0]
        if path in ("/", "/index.html"):
            return "text/html; charset=utf-8", PAGE.read_bytes(), 200
        if path == "/api/maps":
            return self.json({"maps": project.listing()})
        if path == "/api/kits":
            return self.json(project.kits())
        if path.startswith("/api/map/"):
            return self.json(project.detail(self.key(path[len("/api/map/") :])))
        looked = CAMP_ROUTE.match(path)
        if looked:
            target = project.camp_image(looked.group(1), looked.group(2))
            if not target.is_file():
                raise Rejected(f"{target.name} is missing", 404)
            return "image/png", target.read_bytes(), 200
        match = ROUTE.match(path)
        if match:
            target = project.asset(match.group(1), match.group(2))
            if not target.is_file():
                raise Rejected(f"{target.name} is missing", 404)
            return "image/png", target.read_bytes(), 200
        raise Rejected("not found", 404)

    def submit(self):
        project = self.server.project
        path = self.path.split("?", 1)[0]
        body = self.read_json()
        if path.startswith("/api/save/"):
            return self.json(project.save(self.key(path[len("/api/save/") :]), body))
        if path.startswith("/api/reset/"):
            return self.json(project.reset(self.key(path[len("/api/reset/") :])))
        if path == "/api/apply":
            return self.json(project.apply())
        raise Rejected("not found", 404)

    def key(self, text):
        if not KEY.match(text):
            raise Rejected("bad map key")
        return text


def make_server(project, port=0, token=None):
    return localserver.make_server(Handler, project, port, token)


def default_project(field=None):
    return Project(merge.folders_for(None, None), overrides.PATH, field or MOD / "assets" / "field")


def main():
    parser = argparse.ArgumentParser(prog="edit.py", description="Local camp editor: serves on 127.0.0.1 and opens the browser")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--field", default=str(MOD / "assets" / "field"))
    parser.add_argument("--no-open", action="store_true")
    args = parser.parse_args()
    server = make_server(default_project(args.field), args.port)
    url = f"http://{HOST}:{server.server_address[1]}/#t={server.token}"
    print(url, flush=True)
    if not args.no_open:
        subprocess.run(["open", url], check=False)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("stopped")
    finally:
        server.server_close()


if __name__ == "__main__":
    sys.exit(main())
