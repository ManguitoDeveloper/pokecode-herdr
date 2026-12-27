import json
from pathlib import Path

import numpy as np

from catalog import sheet as ets

CATALOG = Path(__file__).resolve().parent / "catalog" / "cliffs.json"
LEFT, MIDDLE, RIGHT = 0, 1, 2
OPEN, TOP, FILL, UPPER, LOWER = "open", "top", "fill", "upper", "lower"
FACE_ROWS = 2
MARGIN = 2


def load_catalog(path=CATALOG):
    with open(path) as f:
        return json.load(f)


def padded(mass):
    return np.pad(mass, MARGIN, mode="edge")


def opened(mass, dx, dy):
    rows, cols = mass.shape
    wide = padded(mass)
    return ~wide[MARGIN + dy : MARGIN + dy + rows, MARGIN + dx : MARGIN + dx + cols]


def categories(mass):
    out = np.full(mass.shape, FILL, dtype=object)
    out[opened(mass, 0, -1)] = TOP
    out[opened(mass, 0, 2)] = UPPER
    out[opened(mass, 0, 1)] = LOWER
    out[~mass] = OPEN
    return out


def column_of(mass, qx):
    side = opened(mass, -1 if qx == 0 else 1, 0)
    return np.where(side, LEFT if qx == 0 else RIGHT, MIDDLE)


ROW_NAMES = {TOP: ("rim-nw", "rim", "rim-ne"), UPPER: ("face-upper-w", "face-upper", "face-upper-e"), LOWER: ("face-lower-w", "face-lower", "face-lower-e")}
FLAT_PIECES = ("fill",)
FACES = (UPPER, LOWER)


class Kit:
    def __init__(self, source, catalog=None, name="norte", mouth=None):
        self.catalog = catalog or load_catalog()
        self.name = name
        self.shape = self.catalog.get("shape", "B")
        self.pieces = {piece: self.crop(source, col, row) for piece, (col, row) in self.catalog["pieces"].items()}
        spec = self.catalog.get("cave")
        self.cave = mouth or ([[self.crop(source, spec["col"] + i, spec["row"] + j) for i in range(spec["w"])] for j in range(spec["h"])] if spec else [])

    def crop(self, source, col, row):
        return source.crop((col * ets.TILE, row * ets.TILE, (col + 1) * ets.TILE, (row + 1) * ets.TILE)).convert("RGBA")


def load_kit(library, name, mouth=None):
    if name == "norte":
        return Kit(library.source("tilesetnorte"), name=name, mouth=mouth)
    entry = load_catalog()["kits"][name]
    return Kit(library.source(entry["sheet"]), entry, name, mouth)


def padded_categories(mass):
    return np.pad(categories(mass), 1, mode="edge")


def piece_name(cat, west, east, west_cat, east_cat):
    if cat == FILL:
        if west == LEFT:
            return "wall-w"
        if east == RIGHT:
            return "wall-e"
        for side, (seen, names) in (("e", (east_cat, ("inner-se-upper", "inner-se-lower"))), ("w", (west_cat, ("inner-sw-upper", "inner-sw-lower")))):
            if seen in FACES:
                return names[FACES.index(seen)]
        return "fill"
    left, middle, right = ROW_NAMES[cat]
    if cat == TOP:
        return left if west == LEFT else right if east == RIGHT else middle
    ends = (OPEN,) if cat == LOWER else (OPEN, LOWER)
    if west_cat in ends:
        return left
    return right if east_cat in ends else middle


def tiles_b(mass):
    cats = padded_categories(mass)
    rows, cols = mass.shape
    west, east = column_of(mass, 0), column_of(mass, 1)
    out = []
    for y, x in np.argwhere(mass):
        wc, ec = cats[y + 1, x], cats[y + 1, x + 2]
        out.append((int(x), int(y), piece_name(cats[y + 1, x + 1], west[y, x], east[y, x], wc, ec)))
    return out


def piece_name_a(n, s, w, e, diagonals):
    if n:
        return "rim-nw" if w and not e else "rim-ne" if e and not w else "rim"
    if s:
        return "face-w" if w and not e else "face-e" if e and not w else "face"
    if w:
        return "wall-w"
    if e:
        return "wall-e"
    for name, open_diagonal in zip(("inner-sw", "inner-se", "inner-nw", "inner-ne"), diagonals):
        if open_diagonal:
            return name
    return "fill"


def tiles_a(mass):
    n, s, w, e = (opened(mass, dx, dy) for dx, dy in ((0, -1), (0, 1), (-1, 0), (1, 0)))
    diagonals = [opened(mass, dx, dy) for dx, dy in ((-1, 1), (1, 1), (-1, -1), (1, -1))]
    return [(int(x), int(y), piece_name_a(n[y, x], s[y, x], w[y, x], e[y, x], [d[y, x] for d in diagonals])) for y, x in np.argwhere(mass)]


def tiles(mass, shape="B"):
    return tiles_a(mass) if shape == "A" else tiles_b(mass)


def standing(name):
    return name not in FLAT_PIECES


def place(scene, kits, levels, caves=()):
    kits = kits if isinstance(kits, (list, tuple)) else [kits]
    for level in range(1, int(levels.max()) + 1):
        kit = kits[min(level, len(kits)) - 1]
        for x, y, name in tiles(levels >= level, kit.shape):
            image = kit.pieces.get(name, kit.pieces["fill"])
            pid = scene.kit.tile(("cliff", kit.name, name if name in kit.pieces else "fill"), image, "object" if standing(name) and name in kit.pieces else "ground")
            scene.put(pid, x, y)
    mouth = kits[0]
    for x, y in caves:
        for j, row in enumerate(mouth.cave):
            for i, image in enumerate(row):
                scene.put(scene.kit.tile(("cave", mouth.name, i, j), image), x + i, y + j)
