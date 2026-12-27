import numpy as np

import terrain
from cells import close_slits, smooth

LIP_ROW = 3
SIDE_ROWS = (1, 2)
FACE_COLUMNS = 3
FACE_ROWS = 2
CREST_ROWS = 3


def neighbours(lip, x):
    here = int(lip[x])
    return int(lip[x - 1]) if x else here, here, int(lip[x + 1]) if x + 1 < len(lip) else here


def rims(left, here, right):
    return [(0, r) for r in range(left, here)] + [(2, r) for r in range(right, here)]


def crest_sides(terraces):
    return {**{x0 - 1: 0 for x0, _ in terraces}, **{x1: 2 for _, x1 in terraces}}


def crest(scene, lip, x0, x1):
    top = int(lip[x0]) - CREST_ROWS
    width = x1 - x0 + 2
    for i, x in enumerate(range(x0 - 1, x1 + 1)):
        column = terrain.slice_index(i, width)
        scene.put(terrain.MESA, x, top, 0, (column, 0))
        if column != 1:
            for r in range(top + 1, int(lip[x])):
                if r > lip[x0]:
                    scene.put(terrain.FACE, x, r, 0, (x % FACE_COLUMNS, (r - int(lip[x0]) - 1) % FACE_ROWS))
                scene.put(terrain.MESA, x, r, 0, (column, SIDE_ROWS[r % 2]))
        scene.extra[top:, x] = True


def cliff(scene, lip, terraces=()):
    sides = crest_sides(terraces)
    for x in range(scene.cols):
        left, here, right = neighbours(lip, x)
        column = 0 if left < here else 2 if right < here else 1
        for r in range(here + (column == 1), scene.rows):
            scene.put(terrain.FACE, x, r, 0, (x % FACE_COLUMNS, (r - here - 1) % FACE_ROWS))
        scene.put(terrain.MESA, x, here, 0, (column, LIP_ROW))
        for side, r in rims(left, here, right):
            if x in sides:
                continue
            if r > min(left, right):
                scene.put(terrain.FACE, x, r, 0, (x % FACE_COLUMNS, (r - here - 1) % FACE_ROWS))
            scene.put(terrain.MESA, x, r, 0, (side, SIDE_ROWS[r % 2]))
            scene.extra[r, x] = True
        scene.extra[here:, x] = True
    for x0, x1 in terraces:
        crest(scene, lip, x0, x1)


def sea(scene, lip):
    cells = np.zeros((scene.rows, scene.cols), dtype=bool)
    for x in range(scene.cols):
        cells[int(lip[x]) :, x] = True
    return close_slits(cells)


def rows_below(shape, edge):
    return np.arange(shape[0])[:, None] >= np.asarray(edge)[None, :]


def shelf(water_cells, lip, widths):
    deep = water_cells & rows_below(water_cells.shape, lip + widths)
    return smooth(deep, 2) & water_cells


def beach(shape, lip, widths):
    return rows_below(shape, lip - widths) & ~rows_below(shape, lip)
