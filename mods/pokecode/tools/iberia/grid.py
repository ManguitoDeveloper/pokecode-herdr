from collections import deque

import numpy as np

NEIGHBOURS = ((0, -1), (1, 0), (0, 1), (-1, 0))
AROUND = NEIGHBOURS + ((1, -1), (1, 1), (-1, 1), (-1, -1))


def flood(walk, start, steps=NEIGHBOURS):
    rows, cols = walk.shape
    seen = np.zeros_like(walk)
    if not walk[start[1], start[0]]:
        return seen
    seen[start[1], start[0]] = True
    queue = deque([start])
    while queue:
        x, y = queue.popleft()
        for dx, dy in steps:
            nx, ny = x + dx, y + dy
            if 0 <= nx < cols and 0 <= ny < rows and walk[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True
                queue.append((nx, ny))
    return seen


def label(walk, steps=NEIGHBOURS):
    rows, cols = walk.shape
    labels = np.full(walk.shape, -1, dtype=np.int32)
    sizes = []
    for y in range(rows):
        for x in range(cols):
            if not walk[y, x] or labels[y, x] >= 0:
                continue
            index = len(sizes)
            labels[y, x] = index
            queue = deque([(x, y)])
            size = 0
            while queue:
                cx, cy = queue.popleft()
                size += 1
                for dx, dy in steps:
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < cols and 0 <= ny < rows and walk[ny, nx] and labels[ny, nx] < 0:
                        labels[ny, nx] = index
                        queue.append((nx, ny))
            sizes.append(size)
    return labels, sizes


def frame(shape, margin):
    keep = np.zeros(shape, dtype=bool)
    keep[margin : shape[0] - margin, margin : shape[1] - margin] = True
    return keep


def windows(clean, width, height):
    rows, cols = clean.shape
    total = np.zeros((rows + 1, cols + 1), dtype=np.int32)
    total[1:, 1:] = clean.astype(np.int32).cumsum(0).cumsum(1)
    filled = total[height:, width:] - total[:-height, width:] - total[height:, :-width] + total[:-height, :-width]
    return [(int(x), int(y)) for y, x in np.argwhere(filled == width * height)]


def ring_ratio(walk, x, y, width, height):
    rows, cols = walk.shape
    x0, y0, x1, y1 = max(x - 1, 0), max(y - 1, 0), min(x + width + 1, cols), min(y + height + 1, rows)
    block = walk[y0:y1, x0:x1]
    inner = walk[y:y + height, x:x + width]
    ring = block.size - inner.size
    return (int(block.sum()) - int(inner.sum())) / ring if ring else 1.0
