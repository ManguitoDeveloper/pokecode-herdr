import numpy as np

TOP, BOTTOM, LEFT, RIGHT = 3, 45, 3, 77
GRID = (3, 4)


def blocks(shape):
    rows = np.array_split(np.arange(TOP, min(BOTTOM, shape[0])), GRID[0])
    cols = np.array_split(np.arange(LEFT, min(RIGHT, shape[1])), GRID[1])
    return [[(r[0], r[-1] + 1, c[0], c[-1] + 1) for c in cols] for r in rows]


def density(blocked):
    return np.array([[blocked[y0:y1, x0:x1].mean() for y0, y1, x0, x1 in row] for row in blocks(blocked.shape)])
