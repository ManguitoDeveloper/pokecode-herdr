from collections import deque

import numpy as np

LOBE_FILL = 1.12


def dilate(cells):
    padded = np.pad(cells, 1)
    h, w = cells.shape
    out = cells.copy()
    for dy in (0, 1, 2):
        for dx in (0, 1, 2):
            out |= padded[dy : dy + h, dx : dx + w]
    return out


def erode(cells):
    return ~dilate(~cells)


def components(cells):
    rows, cols = cells.shape
    labels = np.zeros(cells.shape, dtype=np.int32)
    count = 0
    for y, x in np.argwhere(cells):
        if labels[y, x]:
            continue
        count += 1
        labels[y, x] = count
        queue = deque([(int(x), int(y))])
        while queue:
            cx, cy = queue.popleft()
            for nx, ny in ((cx, cy - 1), (cx + 1, cy), (cx, cy + 1), (cx - 1, cy)):
                if 0 <= nx < cols and 0 <= ny < rows and cells[ny, nx] and not labels[ny, nx]:
                    labels[ny, nx] = count
                    queue.append((nx, ny))
    return labels, count


def drop_small(cells, size):
    labels, count = components(cells)
    out = cells.copy()
    for label in range(1, count + 1):
        member = labels == label
        if member.sum() < size:
            out &= ~member
    return out


def opened(cells):
    return dilate(erode(cells)) & cells


def reach(cells, axis, sign):
    out = np.zeros_like(cells)
    for k in (1, 2, 3, 4):
        out |= np.roll(cells, sign * k, axis)
    return out


def close_pass(cells):
    grown = cells.copy()
    grown |= reach(cells, 0, 1) & reach(cells, 0, -1) & reach(cells, 1, 1) & reach(cells, 1, -1)
    for axis in (0, 1):
        for gap in (1, 2):
            for offset in range(gap):
                grown |= np.roll(cells, 1 + offset, axis) & np.roll(cells, offset - gap, axis)
    return grown


def close_slits(cells):
    grown = close_pass(cells)
    while (grown != cells).any():
        cells, grown = grown, close_pass(grown)
    return grown


def chamfer(cells):
    padded = np.pad(cells, 1)
    h, w = cells.shape
    n, s = ~padded[0:h, 1 : w + 1], ~padded[2 : h + 2, 1 : w + 1]
    west, east = ~padded[1 : h + 1, 0:w], ~padded[1 : h + 1, 2 : w + 2]
    return cells & ~((n & west) | (n & east) | (s & west) | (s & east))


def rect_cells(shape, col, row, w, h):
    cells = np.zeros(shape, dtype=bool)
    c0, r0 = max(col, 0), max(row, 0)
    cells[r0 : max(row + h, 0), c0 : max(col + w, 0)] = True
    return cells


def softened_cells(shape, col, row, w, h, rng):
    cells = rect_cells(shape, col, row, w, h)
    corners = [(0, 0), (1, 0), (0, 1), (1, 1)]
    rng.shuffle(corners)
    for cx, cy in corners[: rng.choice((1, 2, 2, 3))]:
        bw, bh = rng.randint(1, max(1, w // 3)), rng.randint(1, max(1, h // 3))
        x0 = col if cx == 0 else col + w - bw
        y0 = row if cy == 0 else row + h - bh
        cells[max(y0, 0) : max(y0 + bh, 0), max(x0, 0) : max(x0 + bw, 0)] = False
    if w >= 8:
        x0 = rng.randint(col + 2, col + w - 5)
        edge = row if rng.random() < 0.5 else row + h - 1
        notch = rng.randint(2, 3)
        if 0 <= edge < shape[0]:
            cells[edge, max(x0, 0) : max(x0 + notch, 0)] = False
    return cells


def lobe(w, h, rng):
    ys, xs = np.mgrid[0:h, 0:w]
    u, v = (xs + 0.5) / w * 2 - 1, (ys + 0.5) / h * 2 - 1
    theta = np.arctan2(v, u)
    radius = np.ones((h, w))
    for k in rng.sample((2, 3, 4, 5), 3):
        radius += rng.uniform(0.08, 0.22) * np.cos(k * theta + rng.uniform(0, 2 * np.pi))
    return (np.abs(u) ** 3 + np.abs(v) ** 3) ** (1 / 3) < radius * LOBE_FILL


def lobed_cells(shape, col, row, w, h, rng):
    local = np.zeros((h, w), dtype=bool)
    parts = [(0, w, 0, h)]
    if w >= 14:
        span = w * 2 // 3
        low, high = max(3, h * 3 // 4), h
        parts = [(0, span, rng.randint(0, h - low), rng.randint(low, high)), (w - span, span, rng.randint(0, h - low), rng.randint(low, high))]
    for dx, lw, dy, lh in parts:
        lh = min(lh, h - dy)
        local[dy : dy + lh, dx : dx + lw] |= lobe(lw, lh, rng)
    local = smooth(local)
    if local.all():
        local = chamfer(local)
    cells = np.zeros(shape, dtype=bool)
    r0, c0 = max(row, 0), max(col, 0)
    r1, c1 = min(row + h, shape[0]), min(col + w, shape[1])
    cells[r0:r1, c0:c1] = local[r0 - row : r1 - row, c0 - col : c1 - col]
    return cells


def smooth(cells, passes=1):
    for _ in range(passes):
        padded = np.pad(cells, 1, mode="edge")
        h, w = cells.shape
        votes = sum(padded[dy : dy + h, dx : dx + w].astype(np.int8) for dy in (0, 1, 2) for dx in (0, 1, 2))
        cells = votes >= 5
    return cells
