import numpy as np

import camp
import grid
import spot as ranking

BORDER = camp.BORDER
REACH_MIN = 0.4
CELLS_MIN = camp.CELLS_MIN
TRIES = camp.TRIES
CENTRE_WEIGHT = camp.CENTRE_WEIGHT
REACH_WEIGHT = camp.REACH_WEIGHT
CLEAR_WEIGHT = 1.5
MAX_CARVE = 28
MAX_REPAINT = 40
NoCampSpot = camp.NoCampSpot


def inside(mask, spot, size):
    x, y = spot
    return mask[y : y + size[1], x : x + size[0]]


def score(walk, regions, sums, spot, size, carved):
    x, y = spot
    width, height = size
    labels, sizes = regions
    around = labels[max(y - 1, 0) : y + height + 1, max(x - 1, 0) : x + width + 1]
    biggest = max((sizes[i] for i in np.unique(around[around >= 0])), default=0)
    reach = biggest / max(int(walk.sum()), 1)
    if reach < REACH_MIN or biggest < CELLS_MIN:
        return None
    return (
        ranking.margin_cost(ranking.margin(sums, spot, size))
        + ranking.OPEN_WEIGHT * (1 - ranking.openness(sums, spot, size))
        + REACH_WEIGHT * (1 - reach)
        + CENTRE_WEIGHT * ranking.centre_offset(walk.shape, spot, size)
        + CLEAR_WEIGHT * carved
        + ranking.edge_cost(walk.shape, spot, size)
    )


def candidates(walk, clean, carvable, impure, shape):
    frame = grid.frame(walk.shape, BORDER)
    opened = frame & walk
    regions = grid.label(opened)
    sums = ranking.Sums(opened)
    size = shape["size"]
    ranked = []
    for spot in grid.windows(frame & (clean | carvable), *size):
        carved = int(inside(carvable, spot, size).sum())
        stained = int(inside(impure, spot, size).sum())
        value = score(opened, regions, sums, spot, size, stained) if carved <= MAX_CARVE and stained <= MAX_REPAINT else None
        if value is not None:
            ranked.append((value, spot))
    ranked.sort(key=lambda item: item[0])
    return ranked


def window_mask(shape, spot, size):
    mask = np.zeros(shape, dtype=bool)
    mask[spot[1] : spot[1] + size[1], spot[0] : spot[0] + size[0]] = True
    return mask


def unsealed(walk, cleared):
    return grid.frame(walk.shape, BORDER) & (walk | cleared)


def find(walk, clean, carvable, impure, shape, pin=None):
    ranked = candidates(walk, clean, carvable, impure, shape)
    if pin is not None:
        ranked = [item for item in ranked if tuple(int(v) for v in item[1]) == tuple(pin)]
    if not ranked:
        raise NoCampSpot("no open ground fits the camp")
    for _, spot in ranked[:TRIES]:
        cleared = carvable & window_mask(walk.shape, spot, shape["size"])
        final = unsealed(walk, cleared)
        placed = camp.place(shape, *spot)
        reached, pockets = camp.seal(final, placed)
        if not camp.problems(reached, placed) and reached.sum() >= CELLS_MIN:
            return reached, placed, cleared, pockets
    raise NoCampSpot("no candidate survives clearing")
