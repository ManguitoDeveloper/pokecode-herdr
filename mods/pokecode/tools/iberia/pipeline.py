import glob
from pathlib import Path

import camp as camping
import passage
import renderer
import xpdata

EXTERIOR_SKIP = ("Interior", "Mercadona", "Nada", "Giralda Azotea")


class Resources:
    def __init__(self, root=xpdata.IBERIA):
        self.root = Path(root)
        data = self.root / "data"
        self.tilesets = xpdata.load_tilesets(data / "Tilesets.rxdata")
        self.names, self.parents, self.orders = xpdata.load_infos(data / "MapInfos.rxdata")
        self.palettes = {}

    def map_ids(self):
        found = sorted(int(Path(p).stem[3:]) for p in glob.glob(str(self.root / "data" / "Map[0-9]*.rxdata")))
        return [i for i in found if i in self.names]

    def load(self, map_id):
        return xpdata.load_map(self.root / "data" / f"Map{map_id:03d}.rxdata")

    def palette(self, tileset_id):
        if tileset_id not in self.palettes:
            tileset = self.tilesets[tileset_id]
            self.palettes[tileset_id] = renderer.Palette(tileset, self.root / "tilesets", self.root / "autotiles")
        return self.palettes[tileset_id]

    def title(self, map_id):
        return self.names[map_id]

    def path(self, map_id):
        return " / ".join(xpdata.trail(self.names, self.parents, map_id))


class Result:
    def __init__(self, tile_map, tileset, layers, walk, camp, pockets, raw_walk, unsealed):
        self.map = tile_map
        self.tileset = tileset
        self.layers = layers
        self.walk = walk
        self.camp = camp
        self.pockets = pockets
        self.raw_walk = raw_walk
        self.unsealed = unsealed

    @property
    def edited(self):
        return int((self.layers != self.map.layers).any(axis=0).sum())

    @property
    def ratio(self):
        return float(self.walk.mean())


def outdoor(resources, tile_map):
    tileset = resources.tilesets.get(tile_map.tileset_id)
    if tileset is None or tileset.name in EXTERIOR_SKIP:
        return False
    return resources.palette(tile_map.tileset_id).ready


def analyse(tile_map, tileset, shape):
    raw = passage.walk_mask(tileset, tile_map.layers)
    layers, walk, placed, pockets = camping.find(tileset, tile_map.layers, raw, shape)
    unsealed = camping.border_blocked(passage.walk_mask(tileset, layers))
    return Result(tile_map, tileset, layers, walk, placed, pockets, raw, unsealed)


def survey(resources, minimum=(40, 30)):
    rows = []
    for map_id in resources.map_ids():
        tile_map = resources.load(map_id)
        if not outdoor(resources, tile_map) or tile_map.cols < minimum[0] or tile_map.rows < minimum[1]:
            continue
        rows.append(tile_map)
    return rows
