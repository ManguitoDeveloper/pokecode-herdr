import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageSequence

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "field"))

import builtin
import ground
import looks
import mapkit
import shelters

import custombundle
from custombundle import BundleError

MANIFEST = "bundle.json"
FORMAT = "pokecode-builtin"
VERSION = 1
SIDES = ("below", "above", "left", "right")
EFFECTS = ("flame", "smoke")
FRAME_MS = 200


def need(condition, key, message):
    if not condition:
        raise BundleError(f"{key}: {message}")


def numbers(value, count):
    return isinstance(value, list) and len(value) == count and all(type(n) in (int, float) for n in value)


def grid(key, raw, name):
    rows = custombundle.grid_of(key, raw, name, looks.COLS, looks.ROWS)
    return np.array([[cell == "1" for cell in row] for row in rows])


def whole_outline(key, cells):
    around = np.zeros_like(cells)
    around[1:] |= cells[:-1]
    around[:-1] |= cells[1:]
    around[:, 1:] |= cells[:, :-1]
    around[:, :-1] |= cells[:, 1:]
    for row, col in np.argwhere(cells & ~around):
        raise BundleError(f"{key}: a single floor tile at column {col + 1}, row {row + 1} cannot be drawn, give it a neighbour")
    return cells


def floors_of(key, raw):
    floors = raw.get("floors")
    need(isinstance(floors, dict), key, "floors must name a floor for each ground class")
    for ground_class, floor in floors.items():
        need(ground_class == "default" or ground_class in ground.CLASSES, key, f"unknown ground class {ground_class!r}")
        need(floor in ground.FLOORS, key, f"unknown floor {floor!r}, pick one of {', '.join(ground.FLOORS)}")
    need("default" in floors or set(ground.CLASSES) <= set(floors), key, "floors needs a default or all six ground classes")
    return floors


def box_of(key, raw, label):
    need(isinstance(raw, dict), key, f"{label} is not an object")
    for name in ("x", "y", "w", "h", "base"):
        need(type(raw.get(name)) is int, key, f"{label} {name} must be a whole number")
    need(raw["w"] > 0 and raw["h"] > 0, key, f"{label} has no size")
    width, height = looks.SIZE
    inside = raw["x"] >= 0 and raw["y"] >= 0 and raw["x"] + raw["w"] <= width and raw["y"] + raw["h"] <= height
    need(inside and 0 <= raw["base"] <= height, key, f"{label} at {raw['x']},{raw['y']} lies outside the {looks.COLS}x{looks.ROWS} camp")
    return {name: raw[name] for name in ("x", "y", "w", "h", "base")}


def frames_of(key, bundle, raw, field, kind, size):
    name = raw.get(field)
    need(isinstance(name, str) and name, key, f"{field} is empty")
    path = bundle / name
    need(not Path(name).is_absolute() and path.is_file() and path.resolve() == bundle.resolve() / name, key, f"{name} is missing or is a link")
    try:
        with Image.open(path, formats=(kind,)) as image:
            need(image.size == size, key, f"{name} must be {size[0]}x{size[1]}")
            return [(frame.convert("RGBA"), frame.info.get("duration", FRAME_MS)) for frame in ImageSequence.Iterator(image)]
    except (OSError, SyntaxError, Image.DecompressionBombError) as error:
        raise BundleError(f"{key}: {name} is not a readable {kind}") from error


def piece_of(key, bundle, raw):
    item = raw.get("item") if isinstance(raw, dict) else None
    need(isinstance(item, str) and item.strip(), key, "a piece has no item")
    box = box_of(key, raw, f"piece {item}")
    size = (box["w"], box["h"])
    image = frames_of(key, bundle, raw, "file", "PNG", size)[0][0]
    cap = frames_of(key, bundle, raw, "cap", "PNG", size)[0][0] if "cap" in raw else None
    shown = [layer for layer in (image, cap) if layer is not None and layer.getchannel("A").getbbox()]
    need(shown, key, f"piece {item} is fully transparent")
    flat = box["base"] <= box["y"]
    need(not (flat and cap), key, f"flat piece {item} cannot have a cap")
    return {"item": item, **box, "image": image, "cap": cap, "flat": flat}


def pieces_of(key, ident, bundle, raw):
    listed = raw.get("pieces")
    need(isinstance(listed, list), key, "pieces is not a list")
    found = [piece_of(key, bundle, entry) for entry in listed]
    taken = {}
    for number, piece in enumerate(sorted(found, key=lambda piece: (piece["y"], piece["x"]))):
        item = piece["item"]
        taken[item] = taken.get(item, 0) + 1
        piece["name"] = item if taken[item] == 1 else f"{item}#{taken[item]}"
        piece["stem"] = f"{ident}-{number:02d}-{re.sub(r'[^A-Za-z0-9_-]', '-', item)}"
    return found


def moving_of(key, bundle, raw):
    listed = raw.get("fx")
    need(isinstance(listed, list), key, "fx is not a list")
    found = []
    for number, entry in enumerate(listed, start=1):
        box = box_of(key, entry, "moving part")
        size = (box["w"], box["h"])
        frames = frames_of(key, bundle, entry, "file", "WEBP", size)
        still = frames_of(key, bundle, entry, "still", "PNG", size)[0][0]
        found.append({"kind": f"moving-{number}", "frames": [f for f, _ in frames], "ms": [ms for _, ms in frames], "still": still, "x": box["x"], "y": box["y"], "base": box["base"]})
    return found


def spec_of(key, spec):
    for name in ("name", "note"):
        need(isinstance(spec.get(name), str) and spec[name], key, f"looks entry needs a {name}")
    need(type(spec.get("seed")) is int, key, "looks entry needs a whole seed")
    need(numbers(spec.get("focus"), 2), key, "looks entry needs focus as [x, y]")
    need("reach" not in spec or numbers(spec["reach"], 2), key, "reach must be [near, far]")
    chains = spec.get("shelter")
    need(isinstance(chains, dict) and "default" in chains, key, "looks entry needs a shelter with a default")
    for chain in chains.values():
        need(all(name in shelters.SHELTERS for name in chain), key, f"unknown shelter in {chain}")
    pois = spec.get("pois")
    need(isinstance(pois, list) and pois, key, "looks entry needs points of interest")
    for poi in pois:
        need({"name", "prop", "side"} <= set(poi) and poi["side"] in SIDES, key, f"a point of interest needs name, prop and side ({', '.join(SIDES)})")
    for effect in spec.get("fx", []):
        need(effect.get("kind") in EFFECTS and "prop" in effect, key, f"an effect needs a prop and a kind ({', '.join(EFFECTS)})")


def camp_of(bundle, raw, specs):
    ident = raw.get("id") if isinstance(raw, dict) else None
    need(ident in specs, MANIFEST, f"unknown camp {ident!r}, add it to looks.json first")
    key = f"camp-{ident}"
    spec_of(key, specs[ident])
    pieces = pieces_of(key, ident, bundle, raw)
    drawn = {piece["name"] for piece in pieces if not piece["flat"]}
    for wanted in specs[ident]["pois"] + specs[ident].get("fx", []):
        need(wanted["prop"] in drawn, key, f"no standing piece named {wanted['prop']!r}; drawn: {', '.join(sorted(drawn)) or 'none'}")
    drawing = {
        "floors": floors_of(key, raw),
        "cells": whole_outline(key, grid(key, raw, "cells")),
        "blocked": grid(key, raw, "blocked"),
        "pieces": [piece for piece in pieces if not piece["flat"]],
        "flats": [piece for piece in pieces if piece["flat"]],
        "moving": moving_of(key, bundle, raw),
        "origin": raw.get("origin", builtin.ORIGINS[0]),
        "sha256": raw.get("sourceSha256"),
    }
    need(drawing["origin"] in builtin.ORIGINS, key, f"origin must be {' or '.join(builtin.ORIGINS)}")
    return mapkit.MapLook(specs[ident], drawing)


def read(bundle, table=looks.TABLE, only=None):
    data = custombundle.parsed(bundle / MANIFEST)
    need(isinstance(data, dict) and data.get("format") == FORMAT and data.get("version") == VERSION, MANIFEST, f"not a {FORMAT} version {VERSION} bundle")
    camps = data.get("camps")
    need(isinstance(camps, list), MANIFEST, "camps is not a list")
    specs = {spec["id"]: spec for spec in looks.specs(table)}
    wanted = [raw for raw in camps if only is None or (isinstance(raw, dict) and raw.get("id") in only)]
    need(only is None or {raw["id"] for raw in wanted} == set(only), MANIFEST, f"no camp {', '.join(only or [])} in it")
    found = [camp_of(bundle, raw, specs) for raw in wanted]
    need(len({look.id for look in found}) == len(found), MANIFEST, "a camp is listed twice")
    return found
