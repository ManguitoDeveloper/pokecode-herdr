import json
import re

from anim import ANIMS
from common import normalize
from source import closest

DEX = re.compile(r"^\d{4}$")
SHINY_FOLDER = "0000"
SHINY_LEAF = "0001"


class Unresolved(Exception):
    pass


class Tracker:
    def __init__(self, path):
        self.entries = json.loads(path.read_text(encoding="utf-8"))
        self.by_key = {normalize(entry["name"]): dex for dex, entry in self.entries.items()}

    def lookup(self, name):
        if DEX.match(str(name)) and str(name) in self.entries:
            return str(name)
        return self.by_key.get(normalize(name))

    def forms(self, dex):
        return {normalize(sub["name"]): form for form, sub in self.entries[dex]["subgroups"].items() if sub["name"] and form != SHINY_FOLDER}

    def has_sprites(self, dex):
        files = self.entries[dex]["sprite_files"]
        return all(name in files for name in ANIMS)

    def pool(self, exclude, size):
        skipped = {self.lookup(name) for name in exclude} | {"0000"}
        dexes = [dex for dex in sorted(self.entries) if dex not in skipped and self.has_sprites(dex)]
        return dexes if size == "all" else dexes[: int(size)]

    def spec(self, dex, form=None, shiny=False):
        entry = self.entries[dex]
        form_id = self.forms(dex).get(normalize(form)) if form else None
        if form and form_id is None:
            raise Unresolved(f"{entry['name']}: no form {form}; closest {closest(form, list(self.forms(dex)))}")
        folder = form_id or (SHINY_FOLDER if shiny else None)
        path = "/".join(["sprite", dex] + ([folder] if folder else []) + ([SHINY_LEAF] if shiny else []))
        label = entry["name"].replace("_", " ")
        return {
            "id": "-".join([dex] + ([normalize(form)] if form else []) + (["shiny"] if shiny else [])),
            "dex": dex,
            "key": normalize(entry["name"]),
            "name": label + (f" ({form.replace('_', ' ')})" if form else "") + (" (shiny)" if shiny else ""),
            "form": normalize(form) if form else None,
            "shiny": bool(shiny),
            "path": path,
        }

    def resolve(self, entry):
        dex = self.lookup(entry["species"])
        if dex is None:
            raise Unresolved(f"{entry['species']}: no such species; closest {closest(entry['species'], list(self.by_key))}")
        return self.spec(dex, entry.get("form"), entry.get("shiny") is True)
