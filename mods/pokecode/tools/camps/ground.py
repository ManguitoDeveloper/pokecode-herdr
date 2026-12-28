from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

import parts

import autotile
import xptile

TILE = xptile.TILE
COLS = 12
ROWS = 8
AUTOTILES = parts.ets.STATE / "iberia" / "autotiles"
CLASSES = ("grass", "teal", "sand", "earth", "snow", "stone")
REFERENCES = {
    "grass": (168, 232, 136),
    "teal": (124, 216, 172),
    "sand": (248, 222, 180),
    "earth": (200, 156, 108),
    "snow": (190, 238, 246),
    "stone": (136, 136, 136),
}
FLOORS = {
    "dirt": "Sendero Monta_a.png",
    "sand": "Sendero Transparente.png",
    "lawn": "Mancha Canarias.png",
    "flagstone": "Sendero Monta_a.png",
}
FLAG_STOPS = ((126, 130, 138), (158, 162, 170), (190, 194, 200))
RAMPS = {
    ("dirt", "earth"): ((190, 156, 110), (214, 184, 136), (234, 210, 164)),
    ("dirt", "snow"): ((138, 154, 176), (164, 182, 202), (192, 208, 224)),
    ("dirt", "stone"): ((158, 146, 126), (186, 174, 150), (210, 200, 174)),
    ("sand", "sand"): ((190, 142, 96), (212, 168, 114), (230, 192, 140)),
    ("lawn", "grass"): ((142, 206, 104), (176, 236, 124), (204, 250, 152)),
}
FRINGED = ("lawn",)
FRINGE_GREEN = 204
CORNERS = ((0, 0), (0, -1), (-1, 0), (-1, -1))
REGIONS = (((0, 0, 32, 32), False), ((0, 32, 96, 128), False), ((64, 0, 96, 32), True))
LOW_PERCENTILE = 5
HIGH_PERCENTILE = 95


def classify(image):
    pixels = np.asarray(image.convert("RGB")).reshape(-1, 3).astype(np.int32)
    refs = np.array([REFERENCES[name] for name in CLASSES], dtype=np.int32)
    distance = ((pixels[:, None, :] - refs[None, :, :]) ** 2).sum(axis=2)
    votes = np.bincount(distance.argmin(axis=1), minlength=len(CLASSES))
    return CLASSES[int(votes.argmax())]


def frame_of(floor):
    image = Image.open(AUTOTILES / FLOORS[floor]).convert("RGBA")
    cut = xptile.first_frame(image)
    pixels = np.asarray(cut).copy()
    pixels[pixels[..., 3] == 0] = 0
    return Image.fromarray(pixels)


def recoloured(frame, stops):
    pixels = np.asarray(frame).astype(np.float64).copy()
    solid = pixels[..., 3] > 0
    luma = pixels[..., 0] * 0.299 + pixels[..., 1] * 0.587 + pixels[..., 2] * 0.114
    low, high = np.percentile(luma[solid], [LOW_PERCENTILE, HIGH_PERCENTILE])
    level = np.clip((luma - low) / max(high - low, 1.0), 0.0, 1.0)
    dark, mid, light = (np.array(stop, dtype=np.float64) for stop in stops)
    upper = level[..., None] >= 0.5
    blend = np.where(upper, (level[..., None] - 0.5) * 2, level[..., None] * 2)
    colour = np.where(upper, mid + (light - mid) * blend, dark + (mid - dark) * blend)
    pixels[..., :3] = np.where(solid[..., None], colour, 0)
    return Image.fromarray(pixels.round().astype(np.uint8))


def fringe(frame):
    pixels = np.asarray(frame)
    light = (pixels[..., 3] == 0) | (pixels[..., 1] >= FRINGE_GREEN)
    outside = np.zeros(light.shape, dtype=bool)
    for (left, top, right, bottom), corners_only in REGIONS:
        labels, _ = ndimage.label(light[top:bottom, left:right])
        edge = np.zeros(labels.shape, dtype=bool)
        if corners_only:
            for row, col in CORNERS:
                edge[row, col] = True
        else:
            edge[[0, -1], :] = True
            edge[:, [0, -1]] = True
        outside[top:bottom, left:right] = np.isin(labels, np.unique(labels[edge & (labels > 0)]))
    return outside


def without(frame, mask):
    pixels = np.asarray(frame).copy()
    pixels[mask] = 0
    return Image.fromarray(pixels)


def floor_frame(floor, ground_class):
    frame = frame_of(floor)
    stops = FLAG_STOPS if floor == "flagstone" else RAMPS.get((floor, ground_class))
    painted = frame if stops is None else recoloured(frame, stops)
    if floor not in FRINGED:
        return painted
    return without(painted, fringe(frame))


def lobed(lobes, bites=()):
    cells = np.zeros((ROWS, COLS), dtype=bool)
    ys, xs = np.mgrid[0:ROWS, 0:COLS]
    for cx, cy, rx, ry in lobes:
        cells |= ((xs + 0.5 - cx) / rx) ** 2 + ((ys + 0.5 - cy) / ry) ** 2 <= 1.0
    for cx, cy, rx, ry in bites:
        cells &= ((xs + 0.5 - cx) / rx) ** 2 + ((ys + 0.5 - cy) / ry) ** 2 > 1.0
    return smoothed(cells)


def neighbours(cells, dx, dy):
    padded = np.pad(cells, 1, mode="constant", constant_values=False)
    return padded[1 + dy : 1 + dy + ROWS, 1 + dx : 1 + dx + COLS]


def smoothed(cells):
    for _ in range(3):
        count = sum(neighbours(cells, dx, dy).astype(int) for dx, dy in ((0, -1), (1, 0), (0, 1), (-1, 0)))
        cells = (cells & (count >= 2)) | (~cells & (count >= 3))
    return cells


def shapes(cells):
    masks = np.zeros(cells.shape, dtype=np.int32)
    for bit, (dx, dy) in autotile.NEIGHBOURS.items():
        masks |= neighbours(cells, dx, dy).astype(np.int32) * bit
    return masks


def patch(cells, frame):
    canvas = Image.new("RGBA", (COLS * TILE, ROWS * TILE))
    masks = shapes(cells)
    for j, i in np.argwhere(cells):
        tile = xptile.assemble(frame, autotile.pattern(int(masks[j, i])))
        canvas.alpha_composite(tile, (int(i) * TILE, int(j) * TILE))
    return canvas


def bake(look, ground_class, library):
    floor = look.floor_for(ground_class)
    canvas = Image.new("RGBA", (COLS * TILE, ROWS * TILE))
    if floor is not None:
        canvas.alpha_composite(patch(look.cells(), floor_frame(floor, ground_class)))
    for image, x, y in look.flats(ground_class, library):
        canvas.alpha_composite(image, (x, y))
    return canvas
