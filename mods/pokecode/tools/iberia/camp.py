import numpy as np

import grid
import passage
import spot as ranking
import xpdata

BORDER = 2
REACH_MIN = 0.5
CELLS_MIN = 250
MAX_OBJECT = 24
CENTRE_WEIGHT = 15.0
VARIETY_WEIGHT = 1.0
REACH_WEIGHT = 25.0
CLEAR_WEIGHT = 0.6
ROUGH_WEIGHT = 2.0
AVOID_TAGS = (1, 6, 11, 12, 15)
UPPER = slice(1, None)
TRIES = 12
NATURE_WEIGHT = 14.0
NATURAL_NAMES = ("hierba", "sendero", "playa", "trigo", "sueloteide", "camibosque", "mancha")


class NoCampSpot(ValueError):
    pass


def shifted(points, dx, dy):
    return [[px + dx, py + dy] for px, py in points]


def relative(camp):
    x, y = camp["rect"][:2]
    return {
        "size": camp["rect"][2:],
        "slots": shifted(camp["slots"], -x, -y),
        "trainers": shifted(camp["trainers"], -x, -y),
        "exit": shifted([camp["exit"]], -x, -y)[0],
    }


def place(shape, x, y):
    return {
        "rect": [x, y, *shape["size"]],
        "slots": shifted(shape["slots"], x, y),
        "trainers": shifted(shape["trainers"], x, y),
        "exit": shifted([shape["exit"]], x, y)[0],
    }


def top_ids(layers):
    top = np.zeros(layers.shape[1:], dtype=layers.dtype)
    for z in range(layers.shape[0]):
        top = np.where(layers[z] != 0, layers[z], top)
    return top


def clean_cells(tileset, layers, walk):
    clean = walk & ~passage.raised(tileset, layers)
    clean &= ~passage.tagged(tileset, layers, AVOID_TAGS)
    return clean


def rough_cells(tileset, layers):
    return passage.flags_at(tileset, layers, passage.BUSH | passage.COUNTER)


def border_blocked(walk):
    return walk & grid.frame(walk.shape, BORDER)


def objects(tileset, layers, walk):
    upper = (layers[UPPER] != 0).any(axis=0)
    return upper & (~walk | passage.raised(tileset, layers[UPPER]))


def strip(layers, mask):
    result = layers.copy()
    result[UPPER, mask] = 0
    return result


def small_objects(tileset, layers, walk):
    found = objects(tileset, layers, walk)
    labels, sizes = grid.label(found, grid.AROUND)
    movable = np.array([size <= MAX_OBJECT for size in sizes], dtype=bool)
    removable = found & movable[np.clip(labels, 0, None)] if sizes else found
    return labels, sizes, removable


def window_cost(labels, sizes, removable, spot, size, pad=0):
    x0, y0 = max(spot[0] - pad, 0), max(spot[1] - pad, 0)
    x1, y1 = min(spot[0] + size[0] + pad, labels.shape[1]), min(spot[1] + size[1] + pad, labels.shape[0])
    ids = np.unique(labels[y0:y1, x0:x1][removable[y0:y1, x0:x1]])
    return ids, sum(sizes[i] for i in ids)


def natural_ground(tileset, layers):
    slots = layers[0] // xpdata.AUTOTILE_BASE - 1
    names = [any(word in name.lower() for word in NATURAL_NAMES) for name in tileset.autotiles[: xpdata.AUTOTILE_SLOTS]]
    flags = np.array(names + [False], dtype=bool)
    inside = (layers[0] >= xpdata.AUTOTILE_BASE) & (layers[0] < xpdata.TILESET_BASE)
    return inside & flags[np.clip(slots, 0, len(names) - 1)]


def score(walk, regions, top, natural, rough, sums, spot, size, cost):
    x, y = spot
    width, height = size
    labels, sizes = regions
    reach = sizes[labels[y, x]] / max(int(walk.sum()), 1)
    if reach < REACH_MIN or sizes[labels[y, x]] < CELLS_MIN:
        return None
    variety = len(np.unique(top[y : y + height, x : x + width]))
    nature = natural[y : y + height, x : x + width].mean()
    return (
        VARIETY_WEIGHT * variety
        + ranking.margin_cost(ranking.margin(sums, spot, size))
        + ranking.OPEN_WEIGHT * (1 - ranking.openness(sums, spot, size))
        + REACH_WEIGHT * (1 - reach)
        + CENTRE_WEIGHT * ranking.centre_offset(walk.shape, spot, size)
        + CLEAR_WEIGHT * cost
        + ROUGH_WEIGHT * rough[y : y + height, x : x + width].sum()
        + NATURE_WEIGHT * (1 - nature)
        + ranking.edge_cost(walk.shape, spot, size)
    )


def ground_fill(layers, spot, size):
    x, y = spot
    width, height = size
    ground = layers[0, y : y + height, x : x + width]
    present = ground[ground != 0]
    if present.size == 0:
        return 0
    values, counts = np.unique(present, return_counts=True)
    return int(values[counts.argmax()])


def clear_spot(layers, labels, ids, spot, size):
    result = layers.copy()
    result[UPPER, np.isin(labels, ids)] = 0
    x, y = spot
    width, height = size
    window = result[0, y : y + height, x : x + width]
    window[window == 0] = ground_fill(result, spot, size)
    return result


def candidates(tileset, layers, walk, shape):
    labels, sizes, removable = small_objects(tileset, layers, walk)
    cleared = strip(layers, removable)
    walk_c = border_blocked(passage.walk_mask(tileset, cleared))
    regions = grid.label(walk_c)
    clean = clean_cells(tileset, cleared, walk_c)
    top = top_ids(cleared)
    natural = natural_ground(tileset, cleared)
    rough = rough_cells(tileset, cleared)
    sums = ranking.Sums(walk_c)
    size = shape["size"]
    ranked = []
    for spot in grid.windows(clean, *size):
        ids, cost = window_cost(labels, sizes, removable, spot, size, ranking.MARGIN_GOAL)
        value = score(walk_c, regions, top, natural, rough, sums, spot, size, cost)
        if value is not None:
            ranked.append((value, spot, ids))
    ranked.sort(key=lambda item: item[0])
    return labels, ranked


def find(tileset, layers, walk, shape):
    labels, ranked = candidates(tileset, layers, walk, shape)
    if not ranked:
        raise NoCampSpot("no open ground fits the camp")
    for _, spot, ids in ranked[:TRIES]:
        edited = clear_spot(layers, labels, ids, spot, shape["size"])
        final = border_blocked(passage.walk_mask(tileset, edited))
        placed = place(shape, *spot)
        reached, pockets = seal(final, placed)
        if not problems(reached, placed) and reached.sum() >= CELLS_MIN:
            return edited, reached, placed, pockets
    raise NoCampSpot("no candidate survives clearing")


def seal(walk, camp):
    reached = grid.flood(walk, tuple(camp["exit"]))
    return reached, int((walk & ~reached).sum())


def problems(walk, camp):
    spots = camp["slots"] + camp["trainers"] + [camp["exit"]]
    found = [f"tile {tuple(s)} not walkable" for s in spots if not walk[s[1], s[0]]]
    if int(grid.flood(walk, tuple(camp["exit"])).sum()) != int(walk.sum()):
        found.append("walkable tiles not all reachable from the camp exit")
    return found
