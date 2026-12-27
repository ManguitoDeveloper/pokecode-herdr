BLOOMS = {
    "white": ("flower-spray-white", "flower-white", "flower-spray-white", "flower-yellow"),
    "orange": ("flower-bush-orange", "flower-yellow", "flower-white", "flower-bush-orange"),
    "pink": ("flower-spray-pink", "flower-pink-a", "flower-pink-b", "flower-spray-white"),
    "mixed": ("flower-bush-red", "flower-bush-pink", "flower-bush-orange", "flower-bush-white"),
}
BLOOMS["meadow"] = tuple(dict.fromkeys(pid for name in ("white", "orange", "pink", "mixed") for pid in BLOOMS[name]))
PICKET = "picket-white-3"
PAD = "cobble-pad"
CLUSTERS = (
    ((0, 0), (1, 0), (1, 1), (2, 1)),
    ((0, 1), (1, 1), (1, 0), (2, 0)),
    ((0, 0), (1, 1), (2, 0), (2, 1), (0, 1)),
    ((0, 0), (1, 0), (0, 1), (1, 1), (2, 1)),
)
TUFTS = ("tuft-a", "tuft-b", "tuft-c", "tuft-d", "tuft-e", "specks-white")
SETS = {
    "patio-set": (("table-hex", 0, 1), ("chairs-ring", 0, 0)),
    "rock-pair": (("rock-mound", 0, 0), ("rock-mound", 2, 1)),
    "rock-scree": (("rock-mound", 0, 0), ("stones-brown", 2, 2), ("pebbles-b", 3, 1)),
    "stones-pair": (("stones-brown", 0, 0), ("stones-brown", 2, 1), ("pebbles-a", 1, 1)),
    "log-pair": (("log-lying-a", 0, 0), ("log-lying-b", 1, 1)),
    "log-stand": (("log-upright-a", 0, 0), ("log-upright-b", 1, 0)),
    "toll-gate": (("toll-boom.post-l", 0, 0), ("toll-boom.boom", 1, 0), ("toll-boom.post-r", 5, 0)),
    **{f"toll-gate-{k + 2}": (("toll-boom.post-l", 0, 0), (f"toll-boom.span-{k}", 1, 0), ("toll-boom.post-r", k + 1, 0)) for k in (1, 2, 3)},
    "rocks-a": (("rock-mound", 0, 0), ("smash-rock-small", 2, 2), ("pebbles-b", 3, 1)),
    "rocks-b": (("smash-rock-brown", 0, 0), ("stones-brown", 2, 2)),
    "rocks-c": (("smash-rock-brown", 0, 0), ("smash-rock-small", 2, 1), ("pebbles-c", 2, 2)),
    "rocks-d": (("rock-mound", 0, 0), ("stones-brown", 2, 2), ("smash-rock-small", 2, 0)),
    "rocks-e": (("smash-rock-small", 0, 0), ("pebbles-a", 1, 1)),
    "fence-run-12": (("fence-wood-6", 0, 0), ("fence-wood-6", 5, 0)),
    "fence-run-8": (("fence-wood-6", 0, 0), ("fence-wood-end", 5, 0)),
}


def fence(runs):
    left = ("fence-wood-end-l", 0, 0)
    body = [("fence-wood-6", 2 + 6 * k, 0) for k in range(runs)]
    return (left, *body, ("fence-wood-end", 1 + 6 * runs, 0))


RAIL_BODY = ("fence-wood-2a", "fence-wood-2b")
RAIL_MIN = 2
RAIL_CAPPED = 4
SIDES = "nsew"
GATE_POST = "gate-post-blue"
GATE_WIDTH = (1, 3)


def rail(width):
    if width < RAIL_CAPPED:
        return (("fence-wood-end-l", 0, 0), *((("fence-wood-1", 2, 0),) if width == 3 else ()))
    body = [(RAIL_BODY[k % 2], 2 + 2 * k, 0) for k in range((width - RAIL_CAPPED) // 2)]
    odd = [("fence-wood-1", width - 3, 0)] if width % 2 else []
    return (("fence-wood-end-l", 0, 0), *body, *odd, ("fence-wood-end", width - 2, 0))


def palisade(length, axis):
    return tuple(("log-wall-h", i, 0) if axis == "h" else ("log-wall-l", 0, i) for i in range(length))


def pen_ring(w, h):
    top = [("log-wall-tl", 0, 0), *[("log-wall-h", x, 0) for x in range(1, w - 1)], ("log-wall-tr", w - 1, 0)]
    sides = [(part, x, y) for y in range(1, h - 1) for part, x in (("log-wall-l", 0), ("log-wall-r", w - 1))]
    bottom = [("log-wall-h", x, h - 1) for x in range(w)]
    return top + sides + bottom


def gate_cells(w, h, side, at, width):
    cross = {"n": lambda i: (i, 0), "s": lambda i: (i, h - 1), "w": lambda i: (0, i), "e": lambda i: (w - 1, i)}[side]
    return [cross(i) for i in range(at, at + width)], [cross(at - 1), cross(at + width)]


def pen(w, h, side, at, width):
    gap, posts = gate_cells(w, h, side, at, width)
    cut = set(gap) | set(posts)
    ring = [part for part in pen_ring(w, h) if (part[1], part[2]) not in cut]
    return tuple(ring + [(GATE_POST, x, y) for x, y in posts])


def parts(pid):
    return SETS.get(pid, ((pid, 0, 0),))
