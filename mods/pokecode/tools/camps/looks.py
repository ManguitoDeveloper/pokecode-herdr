import json
from pathlib import Path

import ground

TILE = ground.TILE
COLS = ground.COLS
ROWS = ground.ROWS
SIZE = (COLS * TILE, ROWS * TILE)
TABLE = Path(__file__).resolve().parent / "looks.json"
TRAINER_ZONE = [268, 84, 372, 240]


class Look:
    def __init__(self, spec):
        self.id = spec["id"]
        self.name = spec["name"]
        self.note = spec["note"]
        self.lobes = spec["lobes"]
        self.bites = spec.get("bites", [])
        self.floors = spec["floors"]
        self.props = spec["props"]
        self.blocks = spec.get("blocks", [])
        self.shelter = spec["shelter"]
        self.decor = spec.get("decor", [])
        self.fx = spec.get("fx", [])
        self.pois = spec["pois"]
        self.focus = spec["focus"]
        self.reach = spec["reach"]
        self.seed = spec["seed"]
        self.trainer_zone = spec.get("trainerZone", TRAINER_ZONE)

    def cells(self):
        return ground.lobed(self.lobes, self.bites)

    def floor_for(self, ground_class):
        return self.floors.get(ground_class, self.floors["default"])

    def flats(self, ground_class, library):
        found = []
        for entry in self.decor:
            name, col, row = entry[:3]
            classes = entry[3] if len(entry) > 3 else None
            if classes is None or ground_class in classes:
                image, (ox, oy) = library.trimmed(library.sprite(name).image)
                found.append((image, int(col * TILE) + ox, int(row * TILE) + oy))
        return found


def specs(path=TABLE):
    with open(path) as handle:
        return json.load(handle)["looks"]


def load(path=TABLE):
    return [Look(spec) for spec in specs(path) if "props" in spec]
