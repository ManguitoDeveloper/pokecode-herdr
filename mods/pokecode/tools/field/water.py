import numpy as np

import autotile
import iberia
from catalog import sheet as ets
from cells import chamfer, close_slits, dilate, erode


ROUNDED = ("agua", "playa")


class Painter:
    def __init__(self, cells, name):
        self.cells = cells
        self.sheet = iberia.Autotile(name)
        self.frames = self.sheet.frames
        self.masks = autotile.masks(cells)

    def paint(self, canvas, frame):
        for y, x in np.argwhere(self.cells):
            tile = self.sheet.tile(frame, int(self.masks[y, x]))
            canvas.alpha_composite(tile, (int(x) * ets.TILE, int(y) * ets.TILE))


def rounded(cells, rim):
    return chamfer(cells) if rim in ROUNDED else cells


def deep_cells(cells, distance):
    inner = cells
    for _ in range(distance):
        inner = erode(inner)
    return dilate(erode(close_slits(inner))) & inner


def put(scene, cells, rim, distance=0, deep=None):
    scene.put_layer(Painter(cells, rim))
    if deep is None and distance:
        deep = deep_cells(cells, distance)
    if deep is not None and deep.any():
        scene.put_layer(Painter(deep, "deep"))
    scene.extra |= cells
