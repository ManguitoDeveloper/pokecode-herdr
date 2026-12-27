import numpy as np

MESA = "mesa"
FACE = "cliff-face"
CAVE = "cave-wall"
GRASS = "grass-flat"
GRASS_PLAIN = "grass-plain"
PLAIN_SHARE = 0.55
BRIDGE = ("bridge-head", "bridge-mid", "bridge-foot")
STAIRS = {"left": ("stairs-left", "stairs-left-end"), "mid": ("stairs-mid", "stairs-mid-end"), "right": ("stairs-right", "stairs-right-end")}
CAVE_W = 5
CAVE_H = 3
BRIDGE_W = 3


def mark(grid, col, row, w, h, value=True):
    rows, cols = grid.shape
    c0, r0, c1, r1 = max(col, 0), max(row, 0), min(col + w, cols), min(row + h, rows)
    if c0 < c1 and r0 < r1:
        grid[r0:r1, c0:c1] = value


def slice_index(i, n):
    return 0 if i == 0 else 2 if i == n - 1 else 1


def mesa(scene, x, y, w, h, face=0, notch=None):
    rows = [(MESA, 0)] + [(MESA, 1 + k % 2) for k in range(h - 3 - face)] + [(MESA, 3)] + [(None, k) for k in range(face)] + [(MESA, 4)]
    for j, (pid, r) in enumerate(rows):
        for i in range(w):
            c = slice_index(i, w)
            if pid is None:
                scene.put(FACE, x + i, y + j, 0, (i % 3, r % 2))
            elif pid == MESA and r == 4 and notch and notch[0] <= x + i < notch[1]:
                continue
            elif not (c == 1 and r in (1, 2)):
                scene.put(MESA, x + i, y + j, 0, (c, r))
    mark(scene.extra, x, y, w, h)
    if notch:
        mark(scene.open, notch[0], y + h - 1, notch[1] - notch[0], 1)


def cave(scene, x, y):
    scene.put(CAVE, x, y)


def bridge(scene, x, y0, y1):
    head, mid, foot = BRIDGE
    scene.put(head, x, y0)
    for y in range(y0 + 1, y1):
        scene.put(mid, x, y)
    scene.put(foot, x, y1)
    mark(scene.open, x, y0, BRIDGE_W, y1 - y0 + 1)


def hbridge(scene, x0, x1, y):
    head, mid, foot = BRIDGE
    scene.put(head, x0, y, 1)
    for x in range(x0 + 1, x1):
        scene.put(mid, x, y, 1)
    scene.put(foot, x1, y, 1)
    mark(scene.open, x0, y, x1 - x0 + 1, BRIDGE_W)


def autotile(scene, cells, pid, offset=(0, 0)):
    rows, cols = cells.shape
    for y, x in np.argwhere(cells):
        n, s = y > 0 and cells[y - 1, x], y + 1 < rows and cells[y + 1, x]
        w, e = x > 0 and cells[y, x - 1], x + 1 < cols and cells[y, x + 1]
        i = 0 if (not w and e) else 2 if (not e and w) else 1
        j = 0 if (not n and s) else 2 if (not s and n) else 1
        scene.put(pid, int(x) + offset[0], int(y) + offset[1], 0, (i, j))


def stairs(scene, x, y, w, rows):
    for j in range(rows):
        for i in range(w):
            side = "left" if i == 0 else "right" if i == w - 1 else "mid"
            scene.put(STAIRS[side][j == rows - 1], x + i, y + j)
    mark(scene.open, x, y, w, rows)
