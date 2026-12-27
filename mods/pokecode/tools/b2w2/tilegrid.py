from dataclasses import dataclass

import numpy as np

EXACT_PITCH = 16.0
PROJECTED_PITCH = (18.52, 14.9)
EDGE_FLOOR = 40
OFFSET_STEP = 0.25
REPEAT_LIMIT = 0.5


@dataclass(frozen=True)
class Lattice:
    ox: float
    oy: float
    px: float
    py: float
    cols: int
    rows: int

    def box(self):
        return (self.ox, self.oy, self.ox + self.cols * self.px, self.oy + self.rows * self.py)

    def crop(self, top, bottom, left, right):
        return Lattice(self.ox + left * self.px, self.oy + top * self.py, self.px, self.py, self.cols - left - right, self.rows - top - bottom)


def repeat_ratio(pixels, tile=16):
    height, width = pixels.shape[:2]
    rows, cols = height // tile, width // tile
    block = pixels[: rows * tile, : cols * tile].reshape(rows, tile, cols, tile, -1)
    cells = np.ascontiguousarray(block.transpose(0, 2, 1, 3, 4).reshape(rows * cols, -1))
    keys = cells.view(np.dtype((np.void, cells.shape[1] * cells.itemsize)))
    return len(np.unique(keys)) / len(keys)


def is_exact(pixels):
    shifted = pixels[8:, 8:]
    return repeat_ratio(pixels) < REPEAT_LIMIT and repeat_ratio(pixels) < repeat_ratio(shifted)


def edge_profile(pixels, axis):
    step = np.abs(np.diff(pixels.astype(np.int16), axis=axis)).sum(axis=2)
    step = np.where(step > EDGE_FLOOR, step, 0)
    return step.sum(axis=1 - axis).astype(np.float64)


def best_offset(profile, pitch):
    best = (-1.0, 0.0)
    for offset in np.arange(0, pitch, OFFSET_STEP):
        index = np.round(offset + np.arange(int(len(profile) / pitch) + 1) * pitch).astype(int)
        index = index[index < len(profile)]
        best = max(best, (float(profile[index].mean()), float(offset)))
    return best[1]


def detect(pixels):
    height, width = pixels.shape[:2]
    if is_exact(pixels):
        return Lattice(0.0, 0.0, EXACT_PITCH, EXACT_PITCH, width // 16, height // 16)
    px, py = PROJECTED_PITCH
    ox = best_offset(edge_profile(pixels, 1), px)
    oy = best_offset(edge_profile(pixels, 0), py)
    return Lattice(ox, oy, px, py, int((width - ox) // px), int((height - oy) // py))


def edges(start, pitch, count, parts=1):
    return np.round(start + np.arange(count * parts + 1) * pitch / parts).astype(int)
