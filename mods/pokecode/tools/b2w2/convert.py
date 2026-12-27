import re
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image

import camping
import classify as cls
import featurize
import fixes
import tilegrid as lat
import thumbs
import voidfill
import walkmask

TILE = 32
SOURCE = "b2w2"
THEME = "unova"
NAME = re.compile(r"Unova_Route_(\d+)_")
GROUND = cls.CLASSES.index("ground")
VOID = cls.VOID
DONOR_REACH = 10
CLOSE_SHARE = 0.4
DONORS = 8
REGIONS = 3
COLOUR_GAP = 45
MODE_GAP = 20
UNCARVABLE = [cls.CLASSES.index(name) for name in ("water", "cliff", "void", "bridge")]


@dataclass
class Result:
    grid: lat.Lattice
    walk: np.ndarray
    camp: dict
    pockets: int
    repainted: np.ndarray
    pure: np.ndarray
    void: np.ndarray
    ground: np.ndarray
    unsealed: np.ndarray

    @property
    def ratio(self):
        return float(self.walk.mean())


def route_of(path):
    return int(NAME.search(Path(path).name).group(1))


def read(path):
    with Image.open(path) as image:
        return np.asarray(image.convert("RGBA"))


def surveyed(pixels, seen=None):
    grid = lat.detect(pixels if seen is None else seen)
    features, solid = featurize.features(pixels, grid)
    trim = walkmask.trims(walkmask.void_cells(solid))
    if any(trim):
        grid = grid.crop(*trim)
        features, solid = featurize.features(pixels, grid)
    return grid, features, solid


def cleaned(pixels, rects):
    if not fixes.patches(rects):
        return pixels
    return fixes.stamp(pixels, surveyed(pixels)[0], rects)


def place(pixels, grid, labels, raw, ground, region, shape, pin=None):
    clean = region & (ground == GROUND)
    carvable = ~clean & ~np.isin(ground, UNCARVABLE) & (region | ~raw)
    pure = walkmask.clean_cells(labels) & region
    reached, placed, cleared, pockets = camping.find(region, clean, carvable, ~pure, shape, pin)
    window = camping.window_mask(region.shape, placed["rect"][:2], placed["rect"][2:])
    repaint = window & (~pure | off_colour(cell_means(pixels, grid), pure, window))
    return reached, placed, pockets, repaint, pure, camping.unsealed(raw, cleared)


def labelled(pixels, centres, classes, rects=(), seen=None):
    grid, features, solid = surveyed(pixels, seen)
    labels = fixes.paint(cls.classify(features, solid, centres, classes), rects)
    void = walkmask.void_cells(solid)
    ground = walkmask.dominant(labels)
    ground[void] = VOID
    return grid, labels, void, ground


def analyse(pixels, centres, classes, shape, rects=(), pin=None, seen=None):
    grid, labels, void, ground = labelled(pixels, centres, classes, rects, seen)
    raw = walkmask.raw_walk(labels) & ~void
    failure = camping.NoCampSpot("no open ground fits the camp")
    for region in walkmask.regions(raw, camping.CELLS_MIN, REGIONS):
        try:
            reached, placed, pockets, repaint, pure, unsealed = place(pixels, grid, labels, raw, ground, region, shape, pin)
        except camping.NoCampSpot as error:
            failure = error
            continue
        return Result(grid, reached, placed, pockets, repaint, pure, void, ground, unsealed)
    raise failure


def cell_means(pixels, grid):
    small = flatten(pixels).resize((grid.cols, grid.rows), Image.BOX, box=grid.box())
    return np.asarray(small).astype(float)


def dominant_colour(colours):
    gaps = np.abs(colours[:, None, :] - colours[None, :, :]).sum(axis=2)
    return colours[(gaps <= MODE_GAP).sum(axis=1).argmax()]


def off_colour(means, pure, window):
    reference = dominant_colour(means[pure & near_window(pure, window)])
    return np.abs(means - reference).sum(axis=2) > COLOUR_GAP


def near_window(pure, window):
    rows, cols = np.nonzero(window)
    near = np.zeros(pure.shape, dtype=bool)
    near[max(rows.min() - DONOR_REACH, 0) : rows.max() + 1 + DONOR_REACH, max(cols.min() - DONOR_REACH, 0) : cols.max() + 1 + DONOR_REACH] = True
    return near


def flatten(pixels):
    base = Image.new("RGBA", (pixels.shape[1], pixels.shape[0]), (0, 0, 0, 255))
    base.alpha_composite(Image.fromarray(pixels))
    return base.convert("RGB")


def sample(image, grid, tile):
    return image.resize((grid.cols * tile, grid.rows * tile), Image.NEAREST, box=grid.box())


def donor_cells(result):
    window = camping.window_mask(result.pure.shape, result.camp["rect"][:2], result.camp["rect"][2:])
    return [(int(cx), int(cy)) for cy, cx in np.argwhere(result.pure & near_window(result.pure, window))]


def donor_patches(image, result, tile):
    cells = donor_cells(result)
    blocks = [np.asarray(image.crop((x * tile, y * tile, (x + 1) * tile, (y + 1) * tile))).astype(float) for x, y in cells]
    means = np.array([b.mean(axis=(0, 1)) for b in blocks])
    flat = np.array([b.std(axis=(0, 1)).mean() for b in blocks])
    gap = np.abs(means - dominant_colour(means)).sum(axis=1)
    close = np.argsort(gap)[: max(DONORS, int(len(gap) * CLOSE_SHARE))]
    best = close[np.argsort(flat[close])[:DONORS]]
    return [Image.fromarray(blocks[i].astype(np.uint8)) for i in best]


def paint_over(image, result, tile):
    patches = donor_patches(image, result, tile)
    for y, x in np.argwhere(result.repainted):
        image.paste(patches[(int(x) + 2 * int(y)) % len(patches)], (int(x) * tile, int(y) * tile))
    return image


def render(pixels, result):
    flat = flatten(pixels)
    full = sample(flat, result.grid, TILE)
    source = voidfill.plan(voidfill.descriptors(np.asarray(full), TILE), result.void, result.ground)
    full = paint_over(voidfill.paste(full, source, TILE), result, TILE)
    half = paint_over(voidfill.paste(sample(flat, result.grid, TILE // 2), source, TILE // 2), result, TILE // 2)
    return full, half


def walk_lines(walk):
    return ["".join("1" if cell else "0" for cell in row) for row in walk]


def names(route):
    return {"file": f"b2w2-{route}.png", "half": f"b2w2-{route}@half.png", "thumb": f"thumbs/b2w2-{route}.png"}


def entry(route, result):
    files = names(route)
    return {
        "file": files["file"],
        "half": files["half"],
        "seed": route,
        "theme": THEME,
        "walk": walk_lines(result.walk),
        "name": f"Route {route} (Unova)",
        "source": SOURCE,
        "cols": result.grid.cols,
        "rows": result.grid.rows,
        "camp": result.camp,
        "thumb": files["thumb"],
        "open": walk_lines(result.unsealed),
    }


def emit(route, pixels, result, out):
    out = Path(out)
    files = names(route)
    full, half = render(pixels, result)
    out.mkdir(parents=True, exist_ok=True)
    full.save(out / files["file"])
    half.save(out / files["half"])
    thumbs.save(full, out / files["thumb"])
    return entry(route, result), full
