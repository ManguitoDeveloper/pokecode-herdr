from collections import deque

import numpy as np

MIN_WALKABLE = 0.58
BORDER = 3
NEIGHBOURS = ((0, -1), (1, 0), (0, 1), (-1, 0))


def flood(walk, start):
    rows, cols = walk.shape
    seen = np.zeros_like(walk)
    queue = deque([start])
    seen[start[1], start[0]] = True
    while queue:
        x, y = queue.popleft()
        for dx, dy in NEIGHBOURS:
            nx, ny = x + dx, y + dy
            if 0 <= nx < cols and 0 <= ny < rows and walk[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True
                queue.append((nx, ny))
    return seen


def camp_tiles(camp):
    x, y, w, h = camp["rect"]
    return [(col, row) for row in range(y, y + h) for col in range(x, x + w)]


def derive(blocked, camp):
    walk = ~blocked
    walk[:BORDER, :] = False
    walk[-BORDER:, :] = False
    walk[:, :BORDER] = False
    walk[:, -BORDER:] = False
    for col, row in camp_tiles(camp):
        walk[row, col] = True
    reached = flood(walk, tuple(camp["exit"]))
    return reached, int((walk & ~reached).sum())


def lines(walk):
    return ["".join("1" if cell else "0" for cell in row) for row in walk]


def problems(walk, camp, floor=MIN_WALKABLE):
    found = []
    ratio = walk.mean()
    if ratio < floor:
        found.append(f"walkable {ratio:.1%} below {floor:.0%}")
    spots = camp["slots"] + camp["trainers"] + [camp["exit"]]
    found += [f"tile {tuple(s)} not walkable" for s in spots if not walk[s[1], s[0]]]
    if int(flood(walk, tuple(camp["exit"])).sum()) != int(walk.sum()):
        found.append("walkable tiles not all reachable from the camp exit")
    return found
