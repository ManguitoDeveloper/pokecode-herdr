import numpy as np

import camp
import grid
import overrides
import spot as ranking


def ranked(walk, size):
    labels, sizes = grid.label(walk)
    total = max(int(walk.sum()), 1)
    sums = ranking.Sums(walk)
    found = []
    for spot in grid.windows(walk, *size):
        reach = sizes[labels[spot[1], spot[0]]]
        if reach < camp.CELLS_MIN:
            continue
        cost = (
            ranking.margin_cost(ranking.margin(sums, spot, size))
            + ranking.OPEN_WEIGHT * (1 - ranking.openness(sums, spot, size))
            + camp.REACH_WEIGHT * (1 - reach / total)
            + camp.CENTRE_WEIGHT * ranking.centre_offset(walk.shape, spot, size)
            + ranking.edge_cost(walk.shape, spot, size)
        )
        found.append((cost, spot))
    return [spot for _, spot in sorted(found)]


def find(walk, shape):
    for spot in ranked(walk, shape["size"]):
        placed = camp.place(shape, *spot)
        reached, _ = camp.seal(walk, placed)
        if not camp.problems(reached, placed):
            return reached, placed
    width, height = shape["size"]
    raise camp.NoCampSpot(f"no open {width}x{height} ground for the camp")


def settle(entry, shape):
    walk = camp.border_blocked(overrides.open_walk(entry))
    reached, placed = find(walk, shape)
    entry.update(open=overrides.lines(walk), walk=overrides.lines(reached), camp=placed)
