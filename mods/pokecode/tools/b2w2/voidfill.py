import numpy as np

import classify as cls
import grid

PROBE = 8
SHARE_MIN = 0.3
SLACK = 1e-3
SEED = 7
OFFSETS = tuple((dy, dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if (dy, dx) != (0, 0))
BORDER_CLASSES = tuple(cls.CLASSES.index(name) for name in ("tree", "cliff", "water"))
NO_SOURCE = -1


def descriptors(rgb, tile):
    rows, cols = rgb.shape[0] // tile, rgb.shape[1] // tile
    step = tile // PROBE
    block = rgb[: rows * tile, : cols * tile].astype(np.float32) / 255.0
    probe = block.reshape(rows, PROBE, step, cols, PROBE, step, 3).mean(axis=(2, 5))
    return probe.transpose(0, 2, 1, 3, 4).reshape(rows, cols, -1)


def shifted(mask, dy, dx):
    rows, cols = mask.shape
    out = np.zeros_like(mask)
    out[max(-dy, 0) : rows - max(dy, 0), max(-dx, 0) : cols - max(dx, 0)] = mask[max(dy, 0) : rows - max(-dy, 0), max(dx, 0) : cols - max(-dx, 0)]
    return out


def grown(mask):
    out = mask.copy()
    for dy, dx in OFFSETS:
        out |= shifted(mask, dy, dx)
    return out


def neighbour_count(known):
    return sum(shifted(known, dy, dx).astype(np.int16) for dy, dx in OFFSETS)


def border_classes(region, void, ground):
    seen = ground[grown(region) & ~void]
    seen = seen[np.isin(seen, BORDER_CLASSES)]
    counts = np.array([(seen == k).sum() for k in BORDER_CLASSES])
    if not counts.sum():
        return BORDER_CLASSES
    return tuple(k for k, n in zip(BORDER_CLASSES, counts) if n >= SHARE_MIN * counts.sum())


class Pool:
    def __init__(self, desc, void, ground):
        usable = ~void
        for dy, dx in OFFSETS:
            usable &= shifted(~void, dy, dx)
        usable &= np.isin(ground, BORDER_CLASSES)
        for dy, dx in OFFSETS:
            usable &= shifted(ground, dy, dx) == ground
        self.cells = np.argwhere(usable)
        padded = np.pad(desc, ((1, 1), (1, 1), (0, 0)))
        around = [padded[1 + dy + self.cells[:, 0], 1 + dx + self.cells[:, 1]] for dy, dx in OFFSETS]
        self.context = np.stack(around, axis=1)
        self.norms = (self.context**2).sum(axis=2)
        self.flat = self.context.reshape(len(self.cells), len(OFFSETS) * desc.shape[2])
        self.centre = desc[self.cells[:, 0], self.cells[:, 1]]
        self.ground = ground[self.cells[:, 0], self.cells[:, 1]]


def context_of(desc, known, y, x):
    rows, cols = known.shape
    found = np.zeros(len(OFFSETS), dtype=bool)
    probe = np.zeros((len(OFFSETS), desc.shape[2]), dtype=np.float32)
    for index, (dy, dx) in enumerate(OFFSETS):
        ny, nx = y + dy, x + dx
        if 0 <= ny < rows and 0 <= nx < cols and known[ny, nx]:
            found[index] = True
            probe[index] = desc[ny, nx]
    return found, probe


def best_donors(pool, allowed, found, probe):
    weight = found.astype(np.float32)
    distance = pool.norms.dot(weight) - 2 * pool.flat.dot((probe * weight[:, None]).reshape(-1)) + float(((probe**2).sum(axis=1) * weight).sum())
    distance = np.where(allowed, distance, np.inf)
    return np.flatnonzero(distance <= distance.min() + SLACK * probe.shape[1] * weight.sum())


def fill_region(region, state, pool, classes, rng):
    desc, known, source = state
    allowed = np.isin(pool.ground, classes)
    allowed = allowed if allowed.any() else np.ones_like(allowed)
    pending = region.copy()
    count = neighbour_count(known).astype(np.int32)
    while pending.any():
        y, x = np.unravel_index(np.where(pending, count, -1).argmax(), pending.shape)
        found, probe = context_of(desc, known, y, x)
        pick = int(rng.choice(best_donors(pool, allowed, found, probe)))
        source[y, x] = pool.cells[pick]
        desc[y, x] = pool.centre[pick]
        known[y, x] = True
        pending[y, x] = False
        count[max(y - 1, 0) : y + 2, max(x - 1, 0) : x + 2] += 1


def plan(desc, void, ground):
    source = np.full(void.shape + (2,), NO_SOURCE, dtype=np.int32)
    if not void.any() or void.all():
        return source
    pool = Pool(desc, void, ground)
    if not len(pool.cells):
        return source
    labels, sizes = grid.label(void, grid.AROUND)
    rng = np.random.default_rng(SEED)
    state = (desc.copy(), ~void, source)
    for index in range(len(sizes)):
        region = labels == index
        classes = border_classes(region, void, ground)
        if (grown(region) & ~void).any():
            fill_region(region, state, pool, classes, rng)
    return source


def paste(image, source, tile):
    out = image.copy()
    for y, x in np.argwhere(source[..., 0] != NO_SOURCE):
        sy, sx = (int(v) for v in source[y, x])
        out.paste(image.crop((sx * tile, sy * tile, (sx + 1) * tile, (sy + 1) * tile)), (int(x) * tile, int(y) * tile))
    return out
