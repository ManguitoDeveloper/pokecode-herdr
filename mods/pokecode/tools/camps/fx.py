import numpy as np
from PIL import Image

import parts

CELL = 64
FRAMES = 4
SMOKE_ROW = 2
SMOKE_MS = 240
FLAME_MS = 130
LIFT = 14
SMOKE_SHADE = 0.74
SWAY = (0, 2, 0, -2)
FLAME_PAD = 3


def smoke_cells():
    sheet = Image.open(parts.SMOKE).convert("RGBA")
    return [sheet.crop((i * CELL, SMOKE_ROW * CELL, (i + 1) * CELL, (SMOKE_ROW + 1) * CELL)) for i in range(FRAMES)]


def union_box(frames):
    boxes = [frame.getchannel("A").getbbox() for frame in frames]
    return min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)


def base_of(frame, box):
    alpha = np.asarray(frame)[..., 3] > 0
    ys, xs = np.nonzero(alpha)
    bottom = int(ys.max())
    return int(xs[ys >= bottom - 2].mean()) - box[0], bottom - box[1]


def shaded(frame):
    pixels = np.asarray(frame).astype(np.float64).copy()
    pixels[..., :3] *= SMOKE_SHADE
    return Image.fromarray(pixels.round().astype(np.uint8))


def smoke_over(box):
    frames = smoke_cells()
    crop = union_box(frames)
    cut = [shaded(frame.crop(crop)) for frame in frames]
    anchor_x, anchor_y = base_of(frames[0], crop)
    left, top, right, _ = box
    middle = (left + right) // 2
    return {"kind": "smoke", "frames": cut, "ms": SMOKE_MS, "x": middle - anchor_x, "y": top + LIFT - anchor_y}


def swayed(image, amount):
    pixels = np.asarray(image)
    out = np.zeros_like(pixels)
    height = pixels.shape[0]
    for y in range(height):
        shift = round(amount * (1 - y / height))
        out[y] = np.roll(pixels[y], shift, axis=0)
    return Image.fromarray(out)


def flame_over(library, origin):
    whole = library.raw("brazier-flame")
    still = Image.new("RGBA", (whole.width + 2 * FLAME_PAD, whole.height), (0, 0, 0, 0))
    still.alpha_composite(whole, (FLAME_PAD, 0))
    box = still.getchannel("A").getbbox()
    window = (0, 0, still.width, box[3])
    frames = [swayed(still.crop(window), amount) for amount in SWAY]
    return {"kind": "flame", "frames": frames, "ms": FLAME_MS, "x": origin[0] - FLAME_PAD, "y": origin[1]}
