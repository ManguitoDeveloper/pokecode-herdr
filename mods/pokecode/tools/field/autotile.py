import numpy as np

N, NE, E, SE, S, SW, W, NW = 1, 2, 4, 8, 16, 32, 64, 128
OUTER, EDGE_H, EDGE_V, INNER, INTERIOR = range(5)
CELL = 16
COLUMNS = 6
FRAME_WIDTH = 96
FRAME_HEIGHT = 128
CLASSIC_SHAPES = 47

PATTERNS = (
    (27, 28, 33, 34), (5, 28, 33, 34), (27, 6, 33, 34), (5, 6, 33, 34),
    (27, 28, 33, 12), (5, 28, 33, 12), (27, 6, 33, 12), (5, 6, 33, 12),
    (27, 28, 11, 34), (5, 28, 11, 34), (27, 6, 11, 34), (5, 6, 11, 34),
    (27, 28, 11, 12), (5, 28, 11, 12), (27, 6, 11, 12), (5, 6, 11, 12),
    (25, 26, 31, 32), (25, 6, 31, 32), (25, 26, 31, 12), (25, 6, 31, 12),
    (15, 16, 21, 22), (15, 16, 21, 12), (15, 16, 11, 22), (15, 16, 11, 12),
    (29, 30, 35, 36), (29, 30, 11, 36), (5, 30, 35, 36), (5, 30, 11, 36),
    (39, 40, 45, 46), (5, 40, 45, 46), (39, 6, 45, 46), (5, 6, 45, 46),
    (25, 30, 31, 36), (15, 16, 45, 46), (13, 14, 19, 20), (13, 14, 19, 12),
    (17, 18, 23, 24), (17, 18, 11, 24), (41, 42, 47, 48), (5, 42, 47, 48),
    (37, 38, 43, 44), (37, 6, 43, 44), (13, 18, 19, 24), (13, 14, 43, 44),
    (37, 42, 43, 48), (17, 18, 47, 48), (13, 18, 43, 48), (1, 2, 7, 8),
)

QUARTERS = ((N, W, NW), (N, E, NE), (S, W, SW), (S, E, SE))


def cell_xy(number):
    return (number - 1) % COLUMNS, (number - 1) // COLUMNS


def cell_kind(number):
    col, row = cell_xy(number)
    if row < 2:
        return INNER if col >= 4 else INTERIOR
    vertical = col in (0, COLUMNS - 1)
    horizontal = row in (2, 7)
    if vertical and horizontal:
        return OUTER
    if horizontal:
        return EDGE_H
    return EDGE_V if vertical else INTERIOR


def quarter_kind(mask, vertical, horizontal, diagonal):
    near_v, near_h = bool(mask & vertical), bool(mask & horizontal)
    if near_v and near_h:
        return INTERIOR if mask & diagonal else INNER
    if near_v:
        return EDGE_V
    return EDGE_H if near_h else OUTER


def shape(mask):
    return tuple(quarter_kind(mask, *quarter) for quarter in QUARTERS)


def table_shapes():
    return [tuple(cell_kind(n) for n in cells) for cells in PATTERNS]


def shape_index():
    index = {}
    for i, kinds in enumerate(table_shapes()[:-1]):
        index[kinds] = i
    return index


SHAPE_INDEX = shape_index()


def pattern(mask):
    return SHAPE_INDEX[shape(mask)]


def cells(mask):
    return tuple(cell_xy(n) for n in PATTERNS[pattern(mask)])


def masks(same):
    rows, cols = same.shape
    padded = np.pad(same, 1, mode="edge")
    out = np.zeros(same.shape, dtype=np.int16)
    for bit, (dx, dy) in NEIGHBOURS.items():
        out |= padded[1 + dy : 1 + dy + rows, 1 + dx : 1 + dx + cols].astype(np.int16) * bit
    return out


NEIGHBOURS = {N: (0, -1), NE: (1, -1), E: (1, 0), SE: (1, 1), S: (0, 1), SW: (-1, 1), W: (-1, 0), NW: (-1, -1)}
