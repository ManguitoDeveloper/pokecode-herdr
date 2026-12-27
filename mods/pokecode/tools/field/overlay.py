from collections import deque

import numpy as np
from PIL import Image

import iberia
from catalog import sheet as ets

WEBP = {"lossless": True, "quality": 100, "method": 4, "loop": 0}
NEIGHBOURS = tuple((dx, dy) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dx or dy)


def components(mask):
    rows, cols = mask.shape
    seen = np.zeros_like(mask)
    found = []
    for y, x in np.argwhere(mask):
        if seen[y, x]:
            continue
        queue = deque([(int(x), int(y))])
        seen[y, x] = True
        box = [int(x), int(y), int(x), int(y)]
        while queue:
            cx, cy = queue.popleft()
            box = [min(box[0], cx), min(box[1], cy), max(box[2], cx), max(box[3], cy)]
            for dx, dy in NEIGHBOURS:
                nx, ny = cx + dx, cy + dy
                if 0 <= nx < cols and 0 <= ny < rows and mask[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    queue.append((nx, ny))
        found.append(box)
    return found


def overlaps(a, b):
    return a[0] <= b[2] and b[0] <= a[2] and a[1] <= b[3] and b[1] <= a[3]


def merged(boxes):
    boxes = list(boxes)
    again = True
    while again:
        again = False
        for i, a in enumerate(boxes):
            for j in range(i + 1, len(boxes)):
                if overlaps(a, boxes[j]):
                    b = boxes.pop(j)
                    boxes[i] = [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]
                    again = True
                    break
            if again:
                break
    return sorted(boxes)


def rects(mask):
    return [[x0, y0, x1 - x0 + 1, y1 - y0 + 1] for x0, y0, x1, y1 in merged(components(mask))]


def tile_alpha(mask, rect):
    x, y, w, h = rect
    cells = mask[y : y + h, x : x + w].astype(np.uint8) * 255
    return Image.fromarray(np.kron(cells, np.ones((ets.TILE, ets.TILE), dtype=np.uint8)))


def frames(scene, mask, rect, count):
    x, y, w, h = rect
    box = (x * ets.TILE, y * ets.TILE, (x + w) * ets.TILE, (y + h) * ets.TILE)
    alpha = tile_alpha(mask, rect)
    out = []
    for frame in range(count):
        shot = scene.compose(frame).crop(box)
        shot.putalpha(alpha)
        out.append(shot)
    return out


def save(images, path, ms=iberia.FRAME_MS):
    images[0].save(path, save_all=True, append_images=images[1:], duration=ms, **WEBP)


def scaled(images, num, den):
    return [image.resize((image.width * num // den, image.height * num // den), Image.NEAREST) for image in images]


def build(scene, index, folder, density=1):
    mask = scene.animated()
    entries = []
    for k, rect in enumerate(rects(mask)):
        shots = frames(scene, mask, rect, scene.frames())
        name, half = f"water-{index}-{k + 1}.webp", f"water-{index}-{k + 1}@half.webp"
        save(scaled(shots, density, 1), folder / name)
        save(scaled(shots, density, 2), folder / half)
        entries.append({"file": name, "half": half, "rect": rect})
    return entries
