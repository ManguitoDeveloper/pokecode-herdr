from collections import namedtuple

import numpy as np
from PIL import Image

from catalog import sheet as ets

SLOT = 2
PITCH = SLOT * ets.TILE
MARGIN = 1
CANVAS = SLOT + 2 * MARGIN
SINK = 6
CANOPY_SLACK = 12
VARY = 37
ACCENT_AT = 0
EMPTY_AT = 18

Planted = namedtuple("Planted", "col foot tree phase kind tall", defaults=(SLOT,))


def origin(phase):
    return phase % SLOT


def slot_grid(cells, phase, tall=SLOT):
    rows, cols = cells.shape
    x0 = origin(phase)
    width = (cols - x0) // SLOT
    height = rows // tall
    grid = np.zeros((height, width), dtype=bool)
    for sy in range(height):
        for sx in range(width):
            x = x0 + SLOT * sx
            grid[sy, sx] = cells[tall * sy : tall * sy + tall, x : x + SLOT].all()
    return grid


def covered(grid, phase, shape, tall=SLOT):
    out = np.zeros(shape, dtype=bool)
    x0 = origin(phase)
    for sy, sx in np.argwhere(grid):
        out[tall * sy : tall * sy + tall, x0 + SLOT * sx : x0 + SLOT * sx + SLOT] = True
    return out


def uncovered(cells, phase, tall=SLOT):
    return cells & ~covered(slot_grid(cells, phase, tall), phase, cells.shape, tall)


def edge_of(grid, sy, sx):
    height, width = grid.shape
    return any(not (0 <= y < height and 0 <= x < width and grid[y, x]) for y, x in ((sy - 1, sx), (sy + 1, sx), (sy, sx - 1), (sy, sx + 1)))


def alone(grid, sy, sx):
    height, width = grid.shape
    return not any(0 <= y < height and 0 <= x < width and grid[y, x] for y, x in ((sy - 1, sx), (sy + 1, sx), (sy, sx - 1), (sy, sx + 1)))


def variation(grid, sy, sx, seed):
    if alone(grid, sy, sx):
        return "plain"
    roll = (sx * 31 + sy * 17 + seed) % VARY
    if roll == ACCENT_AT:
        return "accent"
    if roll == EMPTY_AT and edge_of(grid, sy, sx):
        return "empty"
    return "plain"


def sprites(members):
    plain = [m.tree for m in members if not m.foot]
    return plain[0], plain[1] if len(plain) > 1 else plain[0]


def trunk_rows(tree):
    solid = np.asarray(tree.image)[..., 3] >= 200
    widths = solid.sum(axis=1)
    count = 0
    for row in range(tree.base - 1, -1, -1):
        if widths[row] >= 0.45 * widths.max():
            break
        count += 1
    return count


def hides_trunk(tree):
    return tree.base - PITCH >= trunk_rows(tree)


def crown_rows(tree, sy, tall=SLOT):
    top = (tall * sy + tall) * ets.TILE - SINK - tree.base
    return max(0, -(-(tall * sy * ets.TILE - top - CANOPY_SLACK) // ets.TILE))


def shade(tree):
    pixels = np.asarray(tree.image)
    solid = pixels[pixels[..., 3] >= 200][:, :3].astype(int)
    order = np.argsort(solid.sum(axis=1))
    dark = solid[order[: max(1, len(order) // 4)]]
    return tuple(int(v) for v in dark.mean(axis=0))


def underlay(kit, tree):
    return kit.tile(("under", tree.id), Image.new("RGBA", (ets.TILE, ets.TILE), (*shade(tree), 255)), "ground")


class Piece:
    def __init__(self, kit, tree, tall=SLOT):
        rows = -(-(tree.base + SINK) // ets.TILE)
        canvas = Image.new("RGBA", (CANVAS * ets.TILE, rows * ets.TILE))
        canvas.alpha_composite(tree.image.crop((0, 0, tree.image.width, min(tree.image.height, rows * ets.TILE))), ((canvas.width - tree.image.width) // 2, rows * ets.TILE - SINK - tree.base))
        flags = np.zeros((rows, CANVAS), dtype=bool)
        flags[rows - tall :, MARGIN : MARGIN + SLOT] = True
        self.id = kit.register(canvas, flags)
        self.rows = rows


def hidden(filled, sy, sx, qy, qx, tall=SLOT):
    step_y = -1 if qy == 0 else 1 if qy == tall - 1 else 0
    step_x = 1 if qx else -1
    near = [(sy, sx + step_x)] + ([(sy + step_y, sx)] if step_y else [])
    return all(filled[y + 1, x + 1] for y, x in near)


def crown_cells(grid, phase, members, room, shape, tall=SLOT):
    out = np.zeros(shape, dtype=bool)
    x0 = origin(phase)
    for sy, sx in np.argwhere(grid):
        if sy == 0 or not grid[sy - 1, sx]:
            lift = max(crown_rows(m.tree, sy, tall) for m in members)
            col = x0 + SLOT * sx
            for r in range(max(tall * sy - lift, 0), tall * sy):
                out[r, col : col + SLOT] = room[r, col : col + SLOT]
    return out


def surrounded(kinds, grid, phase, shape, tall=SLOT):
    rows, cols = shape
    height, width = grid.shape
    filled = np.zeros(grid.shape, dtype=bool)
    for (sy, sx), kind in kinds.items():
        filled[sy, sx] = kind != "empty"
    x0 = origin(phase)
    padded = np.pad(filled, 1, constant_values=False)
    padded[0, :] = True
    padded[-1, :] = tall * height == rows
    padded[:, 0] = x0 == 0
    padded[:, -1] = x0 + SLOT * width == cols
    return padded


def plant(kit, scene, cells, phase, seed, members, room, shape=None):
    tall, cycle = shape or (SLOT, False)
    grid = slot_grid(cells, phase, tall)
    dominant, accent = sprites(members)
    columns = [m.tree for m in members]
    pieces = {}
    planted = []
    held = np.zeros(cells.shape, dtype=bool)
    x0 = origin(phase)
    kinds = {(sy, sx): "plain" if cycle else variation(grid, sy, sx, seed) for sy, sx in np.argwhere(grid)}
    filled = surrounded(kinds, grid, phase, cells.shape, tall)
    for sy, sx in np.argwhere(grid):
        kind = kinds[(sy, sx)]
        if kind == "empty":
            continue
        tree = columns[(sx + phase) % len(columns)] if cycle else accent if kind == "accent" else dominant
        if tree.id not in pieces:
            pieces[tree.id] = Piece(kit, tree, tall)
        piece = pieces[tree.id]
        col, foot = x0 + SLOT * sx, tall * sy + tall
        scene.put(piece.id, col - MARGIN, foot - piece.rows)
        for qy in range(tall):
            for qx in range(SLOT):
                if hidden(filled, sy, sx, qy, qx, tall):
                    scene.put(underlay(kit, tree), col + qx, tall * sy + qy)
        planted.append(Planted(col, foot, tree.id, phase, kind, tall))
        held[tall * sy : foot, col : col + SLOT] = True
        if sy == 0 or not grid[sy - 1, sx]:
            lift = crown_rows(tree, sy, tall)
            for r in range(max(tall * sy - lift, 0), tall * sy):
                if room[r, col : col + SLOT].all():
                    held[r, col : col + SLOT] = True
    scene.solid |= held
    return held, planted
