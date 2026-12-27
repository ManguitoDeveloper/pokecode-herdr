import numpy as np
from PIL import Image

import autotile
import biomes
import cells as grid
import water
from catalog import sheet as ets

RING = (("nw", "n", "ne"), ("w", "c", "e"), ("sw", "s", "se"))
RING_NAMES = tuple(name for row in RING for name in row)
INNER_FALLBACK = "c"


def ring_name(n, s, w, e):
    row = 0 if not n else 2 if not s else 1
    col = 0 if not w else 2 if not e else 1
    return RING[row][col]


def ring_names(cells):
    padded = np.pad(cells, 1, mode="edge")
    rows, cols = cells.shape
    out = {}
    for y, x in np.argwhere(cells):
        n, s, w, e = padded[y, x + 1], padded[y + 2, x + 1], padded[y + 1, x], padded[y + 1, x + 2]
        out[(int(x), int(y))] = ring_name(n, s, w, e)
    return out


def crop(source, col, row, w=1, h=1):
    return source.crop((col * ets.TILE, row * ets.TILE, (col + w) * ets.TILE, (row + h) * ets.TILE)).convert("RGBA")


class RingPainter:
    frames = 1

    def __init__(self, cells, art):
        self.cells = cells
        self.names = ring_names(cells)
        self.art = art

    def paint(self, canvas, frame):
        for (x, y), name in self.names.items():
            canvas.alpha_composite(self.art[name], (x * ets.TILE, y * ets.TILE))


class FillPainter:
    frames = 1

    def __init__(self, cells, art):
        self.cells = cells
        self.art = art

    def paint(self, canvas, frame):
        h, w = len(self.art), len(self.art[0])
        for y, x in np.argwhere(self.cells):
            canvas.alpha_composite(self.art[int(y) % h][int(x) % w], (int(x) * ets.TILE, int(y) * ets.TILE))


def ring_art(library, spec):
    source = library.source(spec["sheet"])
    col, row, w, h = spec["rect"]
    return {name: crop(source, col + i, row + j) for j, names in enumerate(RING) for i, name in enumerate(names)}


def fill_art(library, spec):
    source = library.source(spec["sheet"])
    col, row, w, h = spec["rect"]
    return [[crop(source, col + i, row + j) for i in range(w)] for j in range(h)]


def painter(library, spec, cells):
    table = biomes.assets()
    if "autotile" in spec:
        return water.Painter(cells, spec["autotile"])
    if "ring" in spec:
        return RingPainter(cells, ring_art(library, table["rings"][spec["ring"]]))
    return FillPainter(cells, fill_art(library, table["tiles"][spec["fill"]]))
