import numpy as np
from PIL import Image

from catalog import sheet as ets

COLUMN = 2
MARGIN = 1
CANVAS = COLUMN + 2 * MARGIN
MIN_ROWS = 2
STEP_MIN = 0.25
STEP_MAX = 0.72
CANOPY_SLACK = 12
ATTEMPTS = 6
SOLO_SLACK = 16
JITTER = 14
PAIR_CHANCE = 0.75


def column_runs(cells, phase=0):
    rows, cols = cells.shape
    pairs = cells[:, phase : cols - 1 : COLUMN] & cells[:, phase + 1 : cols : COLUMN]
    runs = []
    for k in range(pairs.shape[1]):
        y = 0
        while y < rows:
            if not pairs[y, k]:
                y += 1
                continue
            end = y
            while end < rows and pairs[end, k]:
                end += 1
            if end - y >= MIN_ROWS:
                runs.append((phase + COLUMN * k, y, end))
            y = end
    return runs


def pick(rng, members, banned, front=False):
    pool = [m for m in members if m.tree.id not in banned and (front or not m.foot)] or [m for m in members if front or not m.foot]
    return rng.choices([m.tree for m in pool], weights=[m.weight for m in pool])[0]


def step_for(depth, picks):
    return (depth - picks[-1].base) / (len(picks) - 1) if len(picks) > 1 else 0


def plan(rng, members, depth, left, pair=None):
    feet = {m.tree.id for m in members if m.foot}
    if pair is not None and rng.random() < PAIR_CHANCE:
        front = next(m.tree for m in members if m.tree.id == pair)
    else:
        front = pick(rng, members, set(left[:1]) | (feet if left[:1] and left[0] in feet else set()), True)
    count = 1 if depth - front.base < SOLO_SLACK else max(2, round((depth - front.base) / front.pitch) + 1)
    for _ in range(ATTEMPTS):
        picks = [front]
        for j in range(1, count):
            picks.append(pick(rng, members, {picks[-1].id} | set(left[j : j + 1])))
        step = step_for(depth, picks)
        reach = min(tree.base for tree in picks)
        if count > 1 and step > STEP_MAX * reach:
            count += 1
        elif count > 2 and step < STEP_MIN * reach:
            count -= 1
        else:
            return picks, step
    return [front], 0


def compose(rng, picks, step, depth):
    bases = [depth - round(i * step) for i in range(len(picks))]
    tops = [base - tree.base for base, tree in zip(bases, picks)]
    above = min(min(tops) // ets.TILE, 0)
    tail = picks[0].image.height - picks[0].base
    below = -(-(depth + tail) // ets.TILE)
    canvas = Image.new("RGBA", (CANVAS * ets.TILE, (below - above) * ets.TILE))
    side = rng.choice((-1, 1))
    for i, (tree, top) in reversed(list(enumerate(zip(picks, tops)))):
        art = tree.image.transpose(Image.Transpose.FLIP_LEFT_RIGHT) if rng.random() < 0.5 else tree.image
        shift = 0 if i == 0 else side * JITTER * (1 if i % 2 else -1)
        canvas.alpha_composite(art, (canvas.width // 2 - art.width // 2 + shift, top - above * ets.TILE))
    return canvas, above, min(tops)


def lift_rows(top, room, col, row):
    need = -(-(-top - CANOPY_SLACK) // ets.TILE) if top < -CANOPY_SLACK else 0
    lift = 0
    while lift < need and row - lift - 1 >= 0 and room[row - lift - 1, col : col + COLUMN].all():
        lift += 1
    return lift


def stamp(kit, scene, cells, rng, members, room=None, phase=0):
    claim = np.zeros(cells.shape, dtype=bool)
    chosen = {}
    feet = {m.tree.id for m in members if m.foot}
    for col, r0, r1 in column_runs(cells, phase):
        depth = (r1 - r0) * ets.TILE
        near, far = chosen.get(col - COLUMN, []), chosen.get(col - 2 * COLUMN, [])
        pair = near[0] if near[:1] and near[0] in feet and far[:1] != near[:1] else None
        picks, step = plan(rng, members, depth, near, pair)
        chosen[col] = [tree.id for tree in picks]
        canvas, above, top = compose(rng, picks, step, depth)
        lift = 0 if room is None else lift_rows(top, room, col, r0)
        flags = np.zeros((canvas.height // ets.TILE, CANVAS), dtype=bool)
        flags[-above - lift : -above + (r1 - r0), MARGIN : MARGIN + COLUMN] = True
        scene.put(kit.register(canvas, flags), col - MARGIN, r0 + above)
        claim[max(r0 - lift, 0) : min(r1 + 1, cells.shape[0]), col : col + COLUMN] = True
    return claim
