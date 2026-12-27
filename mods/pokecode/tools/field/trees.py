import json
from collections import namedtuple
from pathlib import Path

import numpy as np
from PIL import Image

from catalog import sheet as ets

CATALOG = Path(__file__).resolve().parent / "catalog" / "trees.json"
SOURCES = ets.STATE / "iberia" / "tilesets"
ETS = "ets"
SOLID = 200
PITCH_RATIO = 0.62
SHADOW = (0, 0, 0, 64)

Tree = namedtuple("Tree", "id image base pitch")
Member = namedtuple("Member", "tree weight foot")


def load_catalog(path=CATALOG):
    with open(path) as f:
        return json.load(f)


def validate(catalog):
    errors = []
    ids = [s["id"] for s in catalog["sprites"]]
    errors += [f"sprite {i}: duplicate id" for i in sorted({i for i in ids if ids.count(i) > 1})]
    for sprite in catalog["sprites"]:
        x, y, w, h = sprite["box"]
        if min(x, y) < 0 or min(w, h) <= 0:
            errors.append(f"sprite {sprite['id']}: bad box")
        stack = sprite.get("stack")
        if stack and (stack[0] < 2 or stack[1] <= 0 or h <= stack[0] * stack[1]):
            errors.append(f"sprite {sprite['id']}: bad stack")
    for name, members in catalog["families"].items():
        errors += [f"family {name}: unknown sprite {m[0]}" for m in members if m[0] not in ids]
        errors += [f"family {name}: weight of {m[0]} must be positive" for m in members if m[1] <= 0]
        if len([m for m in members if "foot" not in m[2:]]) < 2:
            errors.append(f"family {name}: needs at least 2 sprites that stand behind others")
    return errors


def stacked(image, stack):
    if not stack:
        return image
    count, pitch = stack
    top = image.crop((0, 0, image.width, pitch))
    bottom = image.crop((0, count * pitch, image.width, image.height))
    out = Image.new("RGBA", (image.width, top.height + bottom.height))
    out.paste(top, (0, 0))
    out.paste(bottom, (0, top.height))
    return out


def shadowed(image, ring):
    pixels = np.asarray(image).copy()
    solid = pixels[..., 3] >= SOLID
    for colour in ring:
        pixels[solid & (pixels[..., :3] == colour).all(axis=-1)] = SHADOW
    return Image.fromarray(pixels)


def clipped(image):
    pixels = np.asarray(image).copy()
    columns = np.nonzero((pixels[..., 3] >= SOLID).any(axis=0))[0]
    pixels[:, : columns.min()] = 0
    pixels[:, columns.max() + 1 :] = 0
    return Image.fromarray(pixels)


def trimmed(image):
    box = image.getchannel("A").getbbox()
    return image.crop(box)


def base_row(image):
    solid = np.asarray(image)[..., 3] >= SOLID
    return int(np.nonzero(solid.any(axis=1))[0].max()) + 1


class Library:
    def __init__(self, sheet):
        self.catalog = load_catalog()
        errors = validate(self.catalog)
        if errors:
            raise SystemExit("trees catalog invalid: " + "; ".join(errors))
        self.sheet = sheet
        self.sprites = {s["id"]: s for s in self.catalog["sprites"]}
        self.sources = {ETS: sheet}
        self.built = {}

    def source(self, name):
        if name not in self.sources:
            path = SOURCES / f"{name}.png"
            if not path.is_file():
                raise SystemExit(f"missing {path}: copy the Iberia tileset there")
            self.sources[name] = Image.open(path).convert("RGBA")
        return self.sources[name]

    def tree(self, tid):
        if tid not in self.built:
            spec = self.sprites[tid]
            x, y, w, h = spec["box"]
            image = stacked(self.source(spec["source"]).crop((x, y, x + w, y + h)), spec.get("stack"))
            image = trimmed(clipped(shadowed(image, spec["ring"]) if spec.get("ring") else image))
            base = base_row(image)
            pitch = spec["stack"][1] if spec.get("stack") else round(base * PITCH_RATIO)
            self.built[tid] = Tree(tid, image, base, pitch)
        return self.built[tid]

    def shape(self, name):
        spec = self.catalog.get("shapes", {}).get(name, {})
        return spec.get("rows", 2), spec.get("cycle", False)

    def family(self, name):
        return [Member(self.tree(tid), weight, "foot" in rest) for tid, weight, *rest in self.catalog["families"][name]]
