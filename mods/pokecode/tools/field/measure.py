from collections import deque

import numpy as np

STEPS = ((0, -1), (1, 0), (0, 1), (-1, 0))
DIRECTIONS = ("north", "east", "south", "west")


def labels_of(cells, diagonal=False):
    rows, cols = cells.shape
    out = np.zeros(cells.shape, dtype=np.int32)
    steps = STEPS + (((1, 1), (1, -1), (-1, 1), (-1, -1)) if diagonal else ())
    count = 0
    for y, x in np.argwhere(cells):
        if out[y, x]:
            continue
        count += 1
        out[y, x] = count
        queue = deque([(int(x), int(y))])
        while queue:
            cx, cy = queue.popleft()
            for dx, dy in steps:
                nx, ny = cx + dx, cy + dy
                if 0 <= nx < cols and 0 <= ny < rows and cells[ny, nx] and not out[ny, nx]:
                    out[ny, nx] = count
                    queue.append((nx, ny))
    return out, count


def pieces(cells, diagonal=False):
    out, count = labels_of(cells, diagonal)
    return [out == k for k in range(1, count + 1)]


def facing(mass, direction):
    rows, cols = mass.shape
    edge = np.zeros(mass.shape, dtype=bool)
    if direction == "north":
        edge[1:] = mass[1:] & ~mass[:-1]
    elif direction == "south":
        edge[:-1] = mass[:-1] & ~mass[1:]
    elif direction == "west":
        edge[:, 1:] = mass[:, 1:] & ~mass[:, :-1]
    else:
        edge[:, :-1] = mass[:, :-1] & ~mass[:, 1:]
    return edge


def runs_of(line):
    found = []
    start = None
    for i, value in enumerate(list(line) + [False]):
        if value and start is None:
            start = i
        if not value and start is not None:
            found.append((start, i - start))
            start = None
    return found


def edge_runs(mass):
    found = []
    for direction in DIRECTIONS:
        edge = facing(mass, direction)
        if direction in ("north", "south"):
            for y in range(edge.shape[0]):
                found += [(direction, (x, y), n) for x, n in runs_of(edge[y])]
        else:
            for x in range(edge.shape[1]):
                found += [(direction, (x, y), n) for y, n in runs_of(edge[:, x])]
    return found


def box_filter(cells, side):
    rows, cols = cells.shape
    total = np.zeros((rows + 1, cols + 1), dtype=np.int32)
    total[1:, 1:] = cells.astype(np.int32).cumsum(0).cumsum(1)
    if side > rows or side > cols:
        return np.zeros((0, 0), dtype=np.int32)
    return total[side:, side:] - total[:-side, side:] - total[side:, :-side] + total[:-side, :-side]


def local_width(walk, limit=24):
    rows, cols = walk.shape
    best = np.zeros(walk.shape, dtype=np.int16)
    for side in range(1, limit + 1):
        full = box_filter(walk, side) == side * side
        if not full.any():
            break
        covered = np.zeros(walk.shape, dtype=bool)
        for dy in range(side):
            for dx in range(side):
                covered[dy : dy + full.shape[0], dx : dx + full.shape[1]] |= full
        best[covered] = side
    return best


def outline_contact(cells, wall):
    rows, cols = cells.shape
    total = touching = 0
    for y, x in np.argwhere(cells):
        for dx, dy in STEPS:
            nx, ny = x + dx, y + dy
            if 0 <= nx < cols and 0 <= ny < rows:
                if cells[ny, nx]:
                    continue
                total += 1
                touching += bool(wall[ny, nx])
            else:
                total += 1
                touching += 1
    return touching / total if total else 0.0


def fill_ratio(cells):
    ys, xs = np.nonzero(cells)
    return float(cells.sum()) / ((np.ptp(ys) + 1) * (np.ptp(xs) + 1))


def column_depths(mass, minimum=1):
    depths = []
    for x in range(mass.shape[1]):
        depths += [n for _, n in runs_of(mass[:, x]) if n >= minimum]
    return depths


def reach(cells, start):
    rows, cols = cells.shape
    seen = np.zeros(cells.shape, dtype=bool)
    if not cells[start[1], start[0]]:
        return seen
    seen[start[1], start[0]] = True
    queue = deque([start])
    while queue:
        x, y = queue.popleft()
        for dx, dy in STEPS:
            nx, ny = x + dx, y + dy
            if 0 <= nx < cols and 0 <= ny < rows and cells[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True
                queue.append((nx, ny))
    return seen


def distance_inside(mask):
    rows, cols = mask.shape
    dist = np.full(mask.shape, -1, dtype=np.int16)
    queue = deque()
    for y, x in np.argwhere(mask):
        edge = any(not (0 <= x + dx < cols and 0 <= y + dy < rows) or not mask[y + dy, x + dx] for dx, dy in STEPS)
        if edge:
            dist[y, x] = 1
            queue.append((int(x), int(y)))
    while queue:
        x, y = queue.popleft()
        for dx, dy in STEPS:
            nx, ny = x + dx, y + dy
            if 0 <= nx < cols and 0 <= ny < rows and mask[ny, nx] and dist[ny, nx] < 0:
                dist[ny, nx] = dist[y, x] + 1
                queue.append((nx, ny))
    return dist
