import json
from pathlib import Path

import numpy as np

import classify as cls
import featurize

HERE = Path(__file__).resolve().parent
FIXES = HERE / "fixes.json"
SPLIT = featurize.SPLIT
PATCH = -1
PATCH_NAME = "patch"


def kinds(names):
    return [cls.CLASSES.index(name) for name in names]


def parse(box):
    if box[4] == PATCH_NAME:
        return (*box[:4], PATCH, tuple(box[5]))
    return (*box[:4], cls.CLASSES.index(box[4]), kinds(box[5]) if len(box) > 5 else None)


def load(path=FIXES):
    payload = json.loads(Path(path).read_text(encoding="utf-8"))
    return {int(route): [parse(box) for box in boxes] for route, boxes in payload.items()}


def paint(labels, rects):
    painted = labels.copy()
    for x0, y0, x1, y1, kind, only in rects:
        if kind == PATCH:
            continue
        window = painted[y0 * SPLIT : y1 * SPLIT, x0 * SPLIT : x1 * SPLIT]
        window[:] = kind if only is None else np.where(np.isin(window, only), kind, window)
    return painted


def patches(rects):
    return [(x0, y0, x1, y1, *shift) for x0, y0, x1, y1, kind, shift in rects if kind == PATCH]


def span(origin, pitch, low, high):
    return int(round(origin + low * pitch)), int(round(origin + high * pitch))


def stamp(pixels, grid, rects):
    stamped = pixels.copy()
    height, width = stamped.shape[:2]
    for x0, y0, x1, y1, shift_x, shift_y in patches(rects):
        left, right = span(grid.ox, grid.px, x0, x1)
        top, bottom = span(grid.oy, grid.py, y0, y1)
        if min(left, top, left + shift_x, top + shift_y) < 0 or max(right, right + shift_x) > width or max(bottom, bottom + shift_y) > height:
            raise ValueError(f"patch {(x0, y0, x1, y1)} reaches outside the picture")
        stamped[top:bottom, left:right] = stamped[top + shift_y : bottom + shift_y, left + shift_x : right + shift_x].copy()
    return stamped
