import numpy as np

MARGIN_GOAL = 2
MARGIN_CAP = 4
MARGIN_WEIGHT = 40.0
MARGIN_BONUS = 3.0
OPEN_PAD = 3
OPEN_WEIGHT = 30.0
EDGE_GAP = 8
EDGE_WEIGHT = 2.5


class Sums:
    def __init__(self, open_mask):
        self.rows, self.cols = open_mask.shape
        self.total = np.zeros((self.rows + 1, self.cols + 1), dtype=np.int64)
        self.total[1:, 1:] = open_mask.astype(np.int64).cumsum(0).cumsum(1)

    def count(self, x0, y0, x1, y1):
        t = self.total
        return int(t[y1, x1] - t[y0, x1] - t[y1, x0] + t[y0, x0])

    def inside(self, x0, y0, x1, y1):
        return 0 <= x0 and 0 <= y0 and x1 <= self.cols and y1 <= self.rows


def margin(sums, spot, size, cap=MARGIN_CAP):
    x, y = spot
    width, height = size
    held = sums.count(x, y, x + width, y + height)
    best = 0
    for step in range(1, cap + 1):
        box = (x - step, y - step, x + width + step, y + height + step)
        if not sums.inside(*box):
            break
        area = (box[2] - box[0]) * (box[3] - box[1])
        if sums.count(*box) - held != area - width * height:
            break
        best = step
    return best


def openness(sums, spot, size, pad=OPEN_PAD):
    x, y = spot
    width, height = size
    held = sums.count(x, y, x + width, y + height)
    x0, y0, x1, y1 = max(x - pad, 0), max(y - pad, 0), min(x + width + pad, sums.cols), min(y + height + pad, sums.rows)
    ring = (width + 2 * pad) * (height + 2 * pad) - width * height
    return (sums.count(x0, y0, x1, y1) - held) / ring


def margin_cost(found):
    deficit = max(0, MARGIN_GOAL - found)
    return MARGIN_WEIGHT * deficit - MARGIN_BONUS * min(max(found - MARGIN_GOAL, 0), MARGIN_CAP - MARGIN_GOAL)


def edge_cost(shape, spot, size):
    rows, cols = shape
    x, y = spot
    gap = min(x, y, cols - x - size[0], rows - y - size[1])
    return EDGE_WEIGHT * max(0, EDGE_GAP - gap)


def centre_offset(shape, spot, size):
    rows, cols = shape
    x, y = spot
    return abs(x + size[0] / 2 - cols / 2) / cols + abs(y + size[1] / 2 - rows / 2) / rows
