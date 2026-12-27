import numpy as np

LEDGE = 1
WATER_TAGS = frozenset((5, 7, 8, 9, 16))
BRIDGE = 15
NEUTRAL = 13
ALL_DIRECTIONS = 0x0F
BUSH = 0x40
COUNTER = 0x80
LAYER_ORDER = (2, 1, 0)


def cell_walkable(passages, priorities, terrain, ids):
    for tile in (ids[z] for z in LAYER_ORDER):
        if tile == 0:
            continue
        tag = terrain[tile] if tile < len(terrain) else 0
        flags = passages[tile] if tile < len(passages) else 0
        if tag == BRIDGE:
            return flags & ALL_DIRECTIONS != ALL_DIRECTIONS
        if tag == NEUTRAL:
            continue
        if tag == LEDGE or tag in WATER_TAGS:
            return False
        if flags & ALL_DIRECTIONS == ALL_DIRECTIONS:
            return False
        if (priorities[tile] if tile < len(priorities) else 5) == 0:
            return True
    return True


def walk_mask(tileset, layers):
    rows, cols = layers.shape[1:]
    walk = np.zeros((rows, cols), dtype=bool)
    for y in range(rows):
        for x in range(cols):
            walk[y, x] = cell_walkable(tileset.passages, tileset.priorities, tileset.terrain, layers[:, y, x])
    return walk


def flags_at(tileset, layers, flag):
    hit = np.zeros(layers.shape[1:], dtype=bool)
    for z in range(layers.shape[0]):
        hit |= (tileset.lookup(tileset.passages, layers[z]) & flag) != 0
    return hit


def tagged(tileset, layers, tags):
    hit = np.zeros(layers.shape[1:], dtype=bool)
    for z in range(layers.shape[0]):
        hit |= np.isin(tileset.lookup(tileset.terrain, layers[z]), list(tags))
    return hit


def raised(tileset, layers):
    hit = np.zeros(layers.shape[1:], dtype=bool)
    for z in range(layers.shape[0]):
        ids = layers[z]
        hit |= (ids != 0) & (tileset.lookup(tileset.priorities, ids) > 0)
    return hit
