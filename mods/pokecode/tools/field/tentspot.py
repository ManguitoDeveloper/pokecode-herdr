import mask

ART = (4, 5)
FOOT_ROWS = 3
GROUND_ROWS = 4
SHIFTS = (0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5, -6, 6)
ORDERS = (
    ("left", "above", "below", "right"),
    ("above", "below", "left", "right"),
    ("below", "left", "above", "right"),
)


def anchor(side, rect, art):
    x, y, w, h = rect
    cols, rows = art
    if side == "left":
        return (x - cols, y + h - rows), 1
    if side == "right":
        return (x + w, y + h - rows), 1
    if side == "above":
        return (x + (w - cols) // 2, y - rows), 0
    return (x + (w - cols) // 2, y + h), 0


def candidates(rect, art, side):
    (col, row), axis = anchor(side, rect, art)
    return [(col + s * (1 - axis), row + s * axis) for s in SHIFTS]


def cells(col, row, w, h):
    return [(c, r) for r in range(row, row + h) for c in range(col, col + w)]


def ground(spot):
    col, row, cols, rows = spot
    return cells(col, row + rows - GROUND_ROWS, cols, GROUND_ROWS)


def foot(spot):
    col, row, cols, rows = spot
    return cells(col, row + rows - FOOT_ROWS, cols, FOOT_ROWS)


def fits(walk, spot, taken):
    col, row, cols, rows = spot
    height, width = walk.shape
    if col < 0 or row < 0 or col + cols > width or row + rows > height:
        return False
    return all(walk[r, c] and (c, r) not in taken for c, r in ground(spot))


def holds(walk, start, spot, before):
    copy = walk.copy()
    for c, r in foot(spot):
        copy[r, c] = False
    lost = sum(1 for c, r in foot(spot) if before[r, c])
    return int(mask.flood(copy, start).sum()) == int(before.sum()) - lost


def find(camp, walk, index, art=ART):
    rect = camp["rect"]
    taken = {tuple(p) for p in camp["slots"] + camp["trainers"] + [camp["exit"]]}
    start = tuple(camp["exit"])
    before = mask.flood(walk, start)
    for side in ORDERS[abs(index) % len(ORDERS)]:
        for col, row in candidates(rect, art, side):
            spot = (col, row, *art)
            if fits(walk, spot, taken) and holds(walk, start, spot, before):
                return spot
    return None
