import numpy as np

import tilegrid as lat

SPLIT = 2
LUMA = np.array([0.299, 0.587, 0.114])
SPREAD_WEIGHT = 2.0
DIMS = 8


def block_sums(values, starts_y, starts_x):
    rows = np.add.reduceat(values, starts_y[:-1], axis=0)
    return np.add.reduceat(rows, starts_x[:-1], axis=1)


def quarter_stats(pixels, grid):
    xs = lat.edges(grid.ox, grid.px, grid.cols, SPLIT * 2)
    ys = lat.edges(grid.oy, grid.py, grid.rows, SPLIT * 2)
    crop = pixels[: ys[-1], : xs[-1]].astype(np.float64)
    rgb, alpha = crop[..., :3], crop[..., 3] / 255.0
    luma = (rgb * LUMA).sum(axis=-1)
    area = np.outer(np.diff(ys), np.diff(xs)).astype(np.float64)
    return {
        "rgb": block_sums(rgb, ys, xs) / area[..., None],
        "luma": block_sums(luma, ys, xs) / area,
        "square": block_sums(luma * luma, ys, xs) / area,
        "alpha": block_sums(alpha, ys, xs) / area,
    }


def patchwise(values):
    rows, cols = values.shape[0] // SPLIT, values.shape[1] // SPLIT
    return values.reshape(rows, SPLIT, cols, SPLIT, *values.shape[2:])


def features(pixels, grid):
    stats = quarter_stats(pixels, grid)
    rgb = patchwise(stats["rgb"]).mean(axis=(1, 3)) / 255.0
    luma = patchwise(stats["luma"])
    quarters = luma.transpose(0, 2, 1, 3).reshape(luma.shape[0], luma.shape[2], -1) / 255.0
    mean_luma = patchwise(stats["luma"]).mean(axis=(1, 3))
    square = patchwise(stats["square"]).mean(axis=(1, 3))
    spread = np.sqrt(np.maximum(square - mean_luma**2, 0)) / 255.0 * SPREAD_WEIGHT
    solid = patchwise(stats["alpha"]).mean(axis=(1, 3))
    return np.concatenate([rgb, quarters, spread[..., None]], axis=2).astype(np.float32), solid
