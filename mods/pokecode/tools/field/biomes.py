import json
from collections import namedtuple
from pathlib import Path

import setpieces

CATALOG = Path(__file__).resolve().parent / "catalog" / "biomes.json"
ASSETS = Path(__file__).resolve().parent / "catalog" / "biome-assets.json"
DEFAULT = "meadow"
INHERITED = ("kinds", "defaults")

Biome = namedtuple("Biome", "name variant group outdoor rules ground family cliffs mouth defaults kinds void tufts limits")


def load(path=CATALOG):
    with open(path) as f:
        return json.load(f)


def assets(path=ASSETS):
    with open(path) as f:
        return json.load(f)


def names():
    return list(load())


def variants(name):
    return list(load()[name]["variants"])


def get(name=DEFAULT, variant=None):
    spec = load()[name]
    variant = variant or next(iter(spec["variants"]))
    merged = {**spec, **{k: v for k, v in spec["variants"][variant].items() if k not in INHERITED}}
    for key in INHERITED:
        merged[key] = {**spec.get(key, {}), **spec["variants"][variant].get(key, {})}
    return Biome(
        name, variant, merged["group"], merged["outdoor"], merged["rules"], merged["ground"], merged["family"],
        merged.get("cliffs", ["norte"]), merged.get("mouth"), merged["defaults"], merged["kinds"], merged.get("void"), merged.get("tufts"), merged.get("limits", {}),
    )


def problems(name, variant):
    table = load()
    if name not in table:
        return [f"unknown biome {name!r}, known: {', '.join(table)}"]
    if variant is not None and variant not in table[name]["variants"]:
        return [f"unknown variant {variant!r} of biome {name}, known: {', '.join(table[name]['variants'])}"]
    return []


def register(kit):
    setpieces.register(kit, assets())
