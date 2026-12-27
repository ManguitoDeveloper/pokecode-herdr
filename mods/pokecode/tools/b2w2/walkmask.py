import numpy as np

import classify as cls
import featurize
import grid

SPLIT = featurize.SPLIT
BLOCKED_SHARE = 0.5
CLEAN_SHARE = 1.0
VOID_SOLID = 0.999
EDGE_VOID = 0.9
BORDER = 2


def cell_blocks(labels):
    rows, cols = labels.shape[0] // SPLIT, labels.shape[1] // SPLIT
    cropped = labels[: rows * SPLIT, : cols * SPLIT]
    return cropped.reshape(rows, SPLIT, cols, SPLIT).transpose(0, 2, 1, 3).reshape(rows, cols, SPLIT * SPLIT)


def raw_walk(labels):
    blocks = cell_blocks(labels)
    blocked = (~cls.WALK_TABLE[blocks]).mean(axis=2)
    return blocked < BLOCKED_SHARE


def clean_cells(labels):
    blocks = cell_blocks(labels)
    return cls.CLEAN_TABLE[blocks].mean(axis=2) >= CLEAN_SHARE


def dominant(labels):
    blocks = cell_blocks(labels)
    counts = np.stack([(blocks == k).sum(axis=2) for k in range(len(cls.CLASSES))])
    return counts.argmax(axis=0).astype(np.int16)


def void_cells(solid):
    return cell_blocks(solid).mean(axis=2) < VOID_SOLID


def trims(void):
    sides = []
    for lines in (void.mean(axis=1), void.mean(axis=1)[::-1], void.mean(axis=0), void.mean(axis=0)[::-1]):
        sides.append(int(np.argmin(lines >= EDGE_VOID)) if (lines < EDGE_VOID).any() else len(lines))
    return tuple(sides)


def regions(walk, floor, limit):
    opened = walk & grid.frame(walk.shape, BORDER)
    labels, sizes = grid.label(opened)
    order = sorted((i for i, size in enumerate(sizes) if size >= floor), key=lambda i: -sizes[i])
    return [labels == i for i in order[:limit]]
