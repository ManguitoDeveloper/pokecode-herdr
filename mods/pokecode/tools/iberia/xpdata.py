import unicodedata
from pathlib import Path

import numpy as np

import rubymarshal

STATE = Path.home() / ".local" / "state" / "pokecode"
IBERIA = STATE / "iberia"
LAYERS = 3
AUTOTILE_SLOTS = 7
AUTOTILE_BASE = 48
TILESET_BASE = 384


class TileMap:
    def __init__(self, map_id, tileset_id, layers):
        self.id = map_id
        self.tileset_id = tileset_id
        self.layers = layers

    @property
    def rows(self):
        return self.layers.shape[1]

    @property
    def cols(self):
        return self.layers.shape[2]


class Tileset:
    def __init__(self, tileset_id, name, image, autotiles, passages, priorities, terrain):
        self.id = tileset_id
        self.name = name
        self.image = image
        self.autotiles = autotiles
        self.passages = passages
        self.priorities = priorities
        self.terrain = terrain

    def lookup(self, table, tile_id):
        inside = (tile_id >= 0) & (tile_id < len(table))
        return np.where(inside, table[np.clip(tile_id, 0, len(table) - 1)], 0)


def table_array(table):
    return np.array(table.values, dtype=np.int16)


def load_map(path):
    raw = rubymarshal.load_file(path)
    data = raw.get("data")
    xs, ys, zs = data.sizes
    layers = np.array(data.values, dtype=np.int32).reshape(zs, ys, xs)
    if raw.get("width") != xs or raw.get("height") != ys:
        raise rubymarshal.MarshalError(f"{path} dimensions disagree with its table")
    return TileMap(int(Path(path).stem[3:]), raw.get("tileset_id"), layers)


def load_tilesets(path):
    result = {}
    for index, entry in enumerate(rubymarshal.load_file(path)):
        if entry is None:
            continue
        result[index] = Tileset(
            index,
            entry.get("name"),
            entry.get("tileset_name"),
            list(entry.get("autotile_names")),
            table_array(entry.get("passages")),
            table_array(entry.get("priorities")),
            table_array(entry.get("terrain_tags")),
        )
    return result


def load_infos(path):
    infos = rubymarshal.load_file(path)
    names = {key: info.get("name") for key, info in infos.items()}
    parents = {key: info.get("parent_id") for key, info in infos.items()}
    orders = {key: info.get("order") for key, info in infos.items()}
    return names, parents, orders


def trail(names, parents, map_id):
    chain = []
    seen = set()
    while map_id and map_id in names and map_id not in seen:
        seen.add(map_id)
        chain.append(names[map_id])
        map_id = parents.get(map_id)
    return list(reversed(chain))


def ascii_key(name):
    plain = unicodedata.normalize("NFC", name)
    return "".join(ch if ord(ch) < 128 else "_" for ch in plain).lower()


def find_image(folder, name):
    if not name:
        return None
    candidates = sorted(Path(folder).glob("*.png"))
    for candidate in candidates:
        if candidate.stem == name:
            return candidate
    wanted = ascii_key(name)
    for candidate in candidates:
        if ascii_key(candidate.stem) == wanted:
            return candidate
    return None
