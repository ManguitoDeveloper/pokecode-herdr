import argparse
import json
import re
import shutil
import subprocess
import sys
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

HERE = Path(__file__).resolve().parent
for folder in (HERE.parent / "sprites", HERE.parent / "shared"):
    if str(folder) not in sys.path:
        sys.path.insert(0, str(folder))
if str(HERE) not in sys.path:
    sys.path.append(str(HERE))

import askqueue
import fetching
import localserver
import walkpreview
import roster
import sheetkey
import trainer_overrides as store
from common import BUILD, MOD, STATE, png_bytes, same_file
from localserver import HOST, Rejected
from PIL import Image

PAGE = HERE / "editor.html"
BODY_LIMIT = 256 * 1024
UPLOAD_LIMIT = fetching.MAX_BYTES
TOKEN_HEADER = "X-Roster-Token"
LAND_LOCK = STATE / "land.lock"
LOCK_WAIT = 60
LOCK_POLL = 0.25
SCRATCH = BUILD / "roster-editor"
CREDITS = MOD / "tools" / "credit-notes" / "trainers.md"
THUMB = 320
NAME_LIMIT = 120
TEXT_LIMIT = 4000
FIELD_KINDS = {"art": "art", "sprite": "sheet"}
GROUP_LABELS = {
    "protagonists": "Protagonists",
    "rivals": "Rivals",
    "gym-leaders": "Gym leaders",
    "elite-four": "Elite Four",
    "champions": "Champions",
    "frontier-brains": "Frontier brains",
    "professors": "Professors",
}
GAME_LABELS = {
    "indigo": "Indigo",
    "insurgence": "Insurgence",
    "eeveeexpo": "Eevee Expo",
    "deviantart": "DeviantArt",
    "google": "Google Images",
    "owner": "Owner supplied",
    "custom": "Custom",
}
DEFAULT_WALKER = "Default walker"
KINDS = ("art", "sheet")
STILL = re.compile(r"^(?:preview-)?still-[0246]$")
IMAGE = re.compile(r"^/img/([a-z0-9_]+)/(portrait|art|sheet|keyed|walk|preview-portrait|(?:preview-)?still-[0246])\.png$")
SEND = re.compile(r"^/api/(fetch|upload)/([a-z0-9_]+)/(art|sheet)$")
ASK = re.compile(r"^/api/ask/([a-z0-9_]+)$")
ACT = re.compile(r"^/api/(default-walker|reset|undo)/([a-z0-9_]+)$")
TRAINER = re.compile(r"^/api/trainer/([a-z0-9_]+)$")


@contextmanager
def land_lock(path, wait, poll=LOCK_POLL):
    deadline = time.monotonic() + wait
    while True:
        try:
            path.mkdir()
            break
        except FileExistsError:
            if time.monotonic() > deadline:
                raise Rejected("another build holds the land lock, try again in a minute", 409)
            time.sleep(poll)
    try:
        yield
    finally:
        path.rmdir()


def source_label(item):
    if not item["walker"]:
        return DEFAULT_WALKER
    return GAME_LABELS.get(item["game"], str(item["game"]).title())


def override_of(state, keyed):
    if state is None:
        return None
    return {**{key: state[key] for key in ("art", "sheet", "default_walker", "sources", "time")}, "keyed": keyed}


def mirror(source, target):
    kept = set()
    for file in sorted(source.iterdir()):
        kept.add(file.name)
        if not same_file(file, target / file.name):
            roster.replace_file(file, target / file.name)
    for stale in target.iterdir() if target.is_dir() else []:
        if stale.name not in kept:
            stale.unlink()


class Project:
    def __init__(self, source=None, cache=None, mod=None, credits=None, lock_path=None, scratch=None, lock_wait=LOCK_WAIT):
        self.source = Path(source or roster.SOURCE)
        self.cache = Path(cache or roster.CACHE)
        self.mod = Path(mod or MOD)
        self.credits = Path(credits or CREDITS)
        self.lock_path = Path(lock_path or LAND_LOCK)
        self.scratch = Path(scratch or SCRATCH)
        self.lock_wait = lock_wait
        self.lock = threading.RLock()
        self.folders = None
        self.thumbs = {}

    @property
    def manifest_path(self):
        return self.mod / "assets" / "sprites" / "manifest.json"

    def manifest(self):
        return json.loads(self.manifest_path.read_text(encoding="utf-8"))

    def entry(self, ident):
        found = self.manifest()["trainer"]["roster"].get(ident)
        if found is None:
            raise Rejected(f"unknown trainer {ident}", 404)
        return found

    def locate(self, ident):
        if self.folders is None:
            self.folders = {
                roster.trainer_id(group, label): (group, folder, label)
                for group in roster.GROUPS
                for folder, label in roster.folders_of(self.source, group)
            }
        found = self.folders.get(ident)
        if found is None:
            raise Rejected(f"{ident} has no source folder in {self.source}", 404)
        return found

    def keyed_colour(self, ident):
        chosen = store.find(ident)
        if chosen is None or chosen.sheet is None:
            return None
        colour = sheetkey.corner_colour(roster.read_rgba(chosen.sheet))
        if colour is None:
            return None
        return "#%02x%02x%02x" % colour

    def row(self, ident, item, state):
        return {
            "id": ident,
            "name": item["name"],
            "group": item["group"],
            "region": item["region"],
            "walker": item["walker"],
            "source": source_label(item),
            "debut": item.get("debut"),
            "portrait": item["portrait"],
            "override": override_of(state, self.keyed_colour(ident)),
            "pending": state is not None and state["digest"] != state["applied"],
            "undo": store.undoable(ident),
        }

    def detail(self, ident):
        return self.row(ident, self.entry(ident), store.read_index().get(ident))

    def listing(self):
        index = store.read_index()
        trainers = [self.row(ident, item, index.get(ident)) for ident, item in self.manifest()["trainer"]["roster"].items()]
        groups = [{"key": key, "label": GROUP_LABELS[key]} for key in roster.GROUPS]
        games = self.manifest()["trainer"].get("games", [])
        return {"groups": groups, "games": games, "trainers": trainers, "pending": store.pending()}

    def stamped(self, ident, name, make, force=False, salt=""):
        folder = self.scratch / ident
        stamp = folder / f".{name}"
        wanted = f"{store.digest_of(ident) or 'original'}{salt}"
        with self.lock:
            if force or not stamp.is_file() or stamp.read_text(encoding="utf-8") != wanted:
                shutil.rmtree(folder / name, ignore_errors=True)
                (folder / name).mkdir(parents=True)
                make(folder / name)
                stamp.write_text(wanted, encoding="utf-8")
        return folder / name

    def walk_assets(self, ident):
        _, folder, _ = self.locate(ident)
        in_mod = self.entry(ident)["walker"]
        return self.stamped(ident, "walk", lambda out: walkpreview.assets(ident, folder, out, in_mod), salt=f":{in_mod}")

    def built(self, ident, force=False):
        group, folder, label = self.locate(ident)
        return self.stamped(ident, "build", lambda out: walkpreview.build(group, folder, label, out), force)

    def thumb(self, path):
        key = (str(path), path.stat().st_mtime_ns)
        if key not in self.thumbs:
            image = roster.read_rgba(path)
            image.thumbnail((THUMB, THUMB), Image.LANCZOS)
            self.thumbs[key] = png_bytes(image)
        return self.thumbs[key]

    def art_path(self, ident):
        chosen = store.find(ident)
        if chosen is not None and chosen.art is not None:
            return chosen.art
        _, folder, _ = self.locate(ident)
        return folder / f"{folder.name}.png"

    def image(self, ident, name):
        item = self.entry(ident)
        if name == "art":
            path = self.art_path(ident)
            if not path.is_file():
                raise Rejected(f"{ident} has no artwork", 404)
            return self.thumb(path)
        if name in ("sheet", "keyed", "walk"):
            return (self.walk_assets(ident) / f"{name}.png").read_bytes()
        shown = name.replace("preview-", "")
        folder = self.mod / "assets" / "sprites" / "trainer" / ident
        walker = item["walker"]
        if name.startswith("preview-"):
            built = self.built(ident)
            folder = built / "trainer" / ident
            walker = walkpreview.read_entry(built)["walker"]
        if STILL.match(name) and not walker:
            folder = self.mod / "assets" / "sprites" / "trainer"
        target = folder / f"{shown}.png"
        if not target.is_file():
            raise Rejected(f"{target.name} is missing", 404)
        return target.read_bytes()

    def replace(self, ident, kind, loaded):
        self.entry(ident)
        with self.lock:
            store.store(ident, kind, png_bytes(loaded.image), loaded.source, loaded.name)
            try:
                self.built(ident)
                self.walk_assets(ident)
            except (ValueError, OSError) as error:
                store.undo(ident)
                raise Rejected(f"that image does not work as the {kind}: {error}")
        return self.detail(ident)

    def fetch(self, ident, kind, text):
        self.entry(ident)
        try:
            loaded = fetching.load(text)
        except fetching.FetchError as error:
            raise Rejected(str(error))
        return self.replace(ident, kind, loaded)

    def upload(self, ident, kind, data, name):
        self.entry(ident)
        try:
            image = fetching.decode(data)
        except fetching.FetchError as error:
            raise Rejected(str(error))
        return self.replace(ident, kind, fetching.Loaded(image, None, name[:NAME_LIMIT] or None))

    def requests(self):
        return askqueue.listing()

    def queued(self, trainer, field, text, reason, message):
        entry = askqueue.make(trainer, field, text, reason)
        with self.lock:
            askqueue.append(entry)
        return {"field": field, "route": "request", "message": message, "id": entry["id"]}

    def settle(self, trainer, field, text):
        kind = FIELD_KINDS.get(field)
        if kind is None or fetching.classify(text) == "text":
            return self.queued(trainer, field, text, "text", "sent to the agent")
        try:
            self.replace(trainer["id"], kind, fetching.load(text))
        except fetching.Blocked:
            return self.queued(trainer, field, text, "blocked", f"{fetching.BLOCKED}. The agent was also asked to fetch it")
        except fetching.FetchError as error:
            return self.queued(trainer, field, text, "fetch-failed", f"{error}; sent to the agent instead")
        except Rejected as error:
            return self.queued(trainer, field, text, "unusable-image", f"{error}; sent to the agent instead")
        return {"field": field, "route": "replace", "message": "replaced, check the preview then apply it to the mod"}

    def ask(self, ident, fields):
        item = self.entry(ident)
        trainer = {"id": ident, "name": item["name"], "group": item["group"]}
        sent = [(field, fields[field].strip()) for field in askqueue.FIELDS if field in fields]
        results = [self.settle(trainer, field, text) for field, text in sent if text]
        return {**self.requests(), "trainer": self.detail(ident), "results": results}

    def default_walker(self, ident):
        self.entry(ident)
        with self.lock:
            store.use_default_walker(ident)
        return self.detail(ident)

    def reset(self, ident):
        self.entry(ident)
        with self.lock:
            store.clear(ident)
        return self.detail(ident)

    def undo(self, ident):
        self.entry(ident)
        with self.lock:
            try:
                store.undo(ident)
            except ValueError as error:
                raise Rejected(str(error))
        return self.detail(ident)

    def apply(self, idents):
        unique = list(dict.fromkeys(idents))
        for ident in unique:
            self.entry(ident)
        with self.lock:
            built = {ident: self.rebuilt(ident) for ident in unique}
            if built:
                with land_lock(self.lock_path, self.lock_wait):
                    self.install(built)
            for ident in unique:
                self.credit(ident)
                store.mark_applied(ident)
        index = store.read_index()
        rows = [self.row(ident, self.entry(ident), index.get(ident)) for ident in unique]
        return {"applied": unique, "rows": rows, "pending": store.pending()}

    def rebuilt(self, ident):
        try:
            return self.built(ident, force=True)
        except (ValueError, OSError) as error:
            raise Rejected(f"{self.entry(ident)['name']}: {error}")

    def install(self, built):
        manifest = self.manifest()
        current = self.manifest_path.read_text(encoding="utf-8")
        cached = roster.read_index(self.cache)
        for ident, folder in built.items():
            entry = walkpreview.read_entry(folder)
            mirror(folder / "trainer" / ident, self.mod / "assets" / "sprites" / "trainer" / ident)
            manifest["trainer"]["roster"][ident] = entry
            if cached:
                mirror(folder / "trainer" / ident, self.cache / "trainer" / ident)
                cached[ident] = entry
        if cached:
            store.write_json(self.cache / roster.INDEX, cached)
        text = json.dumps(manifest, separators=(",", ":")) + "\n"
        if text != current:
            store.write_atomic(self.manifest_path, text.encode("utf-8"))

    def credit(self, ident):
        state = store.read_index().get(ident)
        if state is None:
            return
        name = self.entry(ident)["name"]
        labels = {"art": "artwork", "sheet": "sprite"}
        wanted = [f"- {name} {labels[kind]}: {source}" for kind, source in state["sources"].items() if source and fetching.SCHEME.match(source)]
        text = self.credits.read_text(encoding="utf-8") if self.credits.is_file() else ""
        fresh = [line for line in wanted if line not in text.splitlines()]
        if not fresh:
            return
        lead = "" if not text or text.splitlines()[-1].startswith("- ") else "\n"
        store.write_atomic(self.credits, (text + lead + "\n".join(fresh) + "\n").encode("utf-8"))


class Handler(localserver.GuardedHandler):
    server_version = "roster-editor"
    token_header = TOKEN_HEADER
    body_limit = BODY_LIMIT

    def fetch(self):
        project = self.server.project
        path = self.path.split("?", 1)[0]
        if path in ("/", "/index.html"):
            return "text/html; charset=utf-8", PAGE.read_bytes(), 200
        if path == "/api/trainers":
            return self.json(project.listing())
        if path == "/api/requests":
            return self.json(project.requests())
        match = TRAINER.match(path) or IMAGE.match(path)
        if match is None:
            raise Rejected("not found", 404)
        if path.startswith("/api/"):
            return self.json(project.detail(match.group(1)))
        return "image/png", project.image(match.group(1), match.group(2)), 200

    def submit(self):
        project = self.server.project
        path = self.path.split("?", 1)[0]
        sent = SEND.match(path)
        acted = ACT.match(path)
        asked = ASK.match(path)
        if acted:
            return self.json(getattr(project, acted.group(1).replace("-", "_"))(acted.group(2)))
        if sent and sent.group(1) == "upload":
            names = parse_qs(urlsplit(self.path).query).get("name", [""])
            return self.json(project.upload(sent.group(2), sent.group(3), self.read_body(UPLOAD_LIMIT), names[0]))
        if sent:
            return self.json(project.fetch(sent.group(2), sent.group(3), self.link(self.read_json())))
        if asked:
            return self.json(project.ask(asked.group(1), self.fields(self.read_json())))
        if path == "/api/apply":
            return self.json(project.apply(self.chosen(self.read_json())))
        raise Rejected("not found", 404)

    def link(self, body):
        text = body.get("url") if isinstance(body, dict) else None
        if not isinstance(text, str):
            raise Rejected("send a link or a file path")
        return text

    def fields(self, body):
        found = body.get("fields") if isinstance(body, dict) else None
        if not isinstance(found, dict) or not all(key in askqueue.FIELDS and isinstance(value, str) for key, value in found.items()):
            raise Rejected("send the fields as an object of art, sprite and comment text")
        if any(len(value) > TEXT_LIMIT for value in found.values()):
            raise Rejected(f"each field must be under {TEXT_LIMIT} characters")
        if not any(value.strip() for value in found.values()):
            raise Rejected("write a comment or fill a field first")
        return found

    def chosen(self, body):
        if not isinstance(body, dict):
            raise Rejected("apply body must be an object")
        if body.get("all"):
            return store.pending()
        idents = body.get("ids")
        if not isinstance(idents, list) or not all(isinstance(ident, str) and store.IDENT.match(ident) for ident in idents):
            raise Rejected("ids must be a list of trainer ids")
        return idents


def make_server(project, port=0, token=None):
    return localserver.make_server(Handler, project, port, token)


def default_project():
    return Project()


def main():
    parser = argparse.ArgumentParser(prog="edit.py", description="Local trainer roster editor: serves on 127.0.0.1 and opens the browser")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--no-open", action="store_true")
    args = parser.parse_args()
    project = default_project()
    shutil.rmtree(project.scratch, ignore_errors=True)
    server = make_server(project, args.port)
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
