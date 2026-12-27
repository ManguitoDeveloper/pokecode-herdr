import json
from pathlib import Path

CATALOG = Path(__file__).resolve().parent / "catalog" / "setpieces.json"
ROLES = ("ball", "rock", "seabrock", "sign", "portal", "cave", "big", "fence", "ladder", "bridge", "dressing", "boat", "landmark", "orchard", "crop")


def load(path=CATALOG):
    with open(path) as f:
        return json.load(f)


def walk_rows(entry):
    _, _, w, h = entry["rect"]
    blocked = {tuple(c) for c in entry["blocks"]}
    return ["".join("0" if (i, j) in blocked else "1" for i in range(w)) for j in range(h)]


def register(kit, catalog=None):
    catalog = catalog or load()
    for entry in catalog["pieces"]:
        kit.pieces[entry["id"]] = {
            "id": entry["id"],
            "kind": entry["role"],
            "rect": entry["rect"],
            "layer": "decor" if entry["role"] == "decor" else "object",
            "walk": walk_rows(entry),
            "weight": 1,
            "sheet": entry["sheet"],
            "tops": entry["tops"],
            **{key: entry[key] for key in ("axis", "clear", "seal") if key in entry},
        }
    for pid, spec in catalog.get("flips", {}).items():
        if spec["of"] not in kit.pieces:
            continue
        kit.pieces[pid] = {**kit.pieces[spec["of"]], "id": pid, "of": spec["of"], "flip": spec["flip"]}
