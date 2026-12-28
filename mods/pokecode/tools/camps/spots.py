import heapq
import math
import random

import numpy as np

import looks

TILE = looks.TILE
COLS = looks.COLS
ROWS = looks.ROWS
WIDTH, HEIGHT = looks.SIZE
RESIDENT = {"rx": 24, "ry": 20, "cy": -20}
TRAINER = {"rx": 18, "ry": 26, "cy": -26}
WALKER = {"rx": 14, "ry": 24, "cy": -24}
STEP = 4
EDGE = 2
ROOM_STEP = 0.1
ROOM_MAX = 2.2
SEATS = 18
MIN_INSIDE = 6
MAX_INSIDE = 9
MIN_POIS = 4
TRAINERS = 3
EXIT = (11 * TILE + TILE // 2, 7 * TILE + TILE // 2)
SEAT_PAD = 16
MEMBER_REACH = (62, 84)
CLUSTER_SIZES = (1, 2, 2, 3)
CLUSTER_GAP = 96
SOLID = 40
SAMPLE = 6
GAP = 2
AIR = 14
PROP_MARGIN = 3
POI_AIR = 8
ROOT = 12
ATTEMPTS = 80
CELL = 8
GRID = (WIDTH // CELL, HEIGHT // CELL)
FACES = {"down": 0, "right": 2, "up": 4, "left": 6}
STAND_REACH = 72
HEEL_REACH = (52, 64)
HEEL_WAYS = 8
ROOMY = 2
BEHIND = {"down": (0, -1), "up": (0, 1), "left": (1, 0), "right": (-1, 0)}
SEAT_POIS = 2
POI_APART = 56
WALK_CAP = 340
MIN_STOPS = 4
LANE_STOPS = 4


def body_points(x, y, body):
    points = []
    cy = y + body["cy"]
    for gx in range(-body["rx"], body["rx"] + 1, SAMPLE):
        for gy in range(-body["ry"], body["ry"] + 1, SAMPLE):
            if (gx / body["rx"]) ** 2 + (gy / body["ry"]) ** 2 <= 1.0:
                points.append((x + gx, cy + gy))
    return points


def box_points(x, y, body):
    xs = list(range(-body["rx"], body["rx"] + 1, SAMPLE)) + [body["rx"]]
    ys = list(range(-body["ry"], body["ry"] + 1, SAMPLE)) + [body["ry"]]
    return [(x + gx, y + body["cy"] + gy) for gx in xs for gy in ys]


def grown(mask, amount):
    out = mask.copy()
    for _ in range(amount):
        step = out.copy()
        step[1:, :] |= out[:-1, :]
        step[:-1, :] |= out[1:, :]
        step[:, 1:] |= out[:, :-1]
        step[:, :-1] |= out[:, 1:]
        out = step
    return out


def tile_of(px, py):
    return int(px // TILE), int(py // TILE)


def inside(points):
    return all(-EDGE <= px < WIDTH + EDGE and -EDGE <= py < HEIGHT + EDGE for px, py in points)


class Field:
    def __init__(self, kit):
        self.kit = kit
        self.ground = kit.look.cells()
        self.solid = {}
        for body in kit.bodies:
            self.solid[id(body)] = self.mask(body["image"], body["x"], body["y"])
        self.cap = np.zeros((HEIGHT, WIDTH), dtype=bool)
        for cap in kit.caps:
            self.cap |= self.mask(cap["image"], cap["x"], cap["y"])
        for body in kit.bodies:
            if body.get("keep"):
                self.cap |= self.solid[id(body)]
        for effect in kit.fx:
            self.cap |= self.mask(effect["frames"][0], effect["x"], effect["y"])
        self.prop = self.cap.copy()
        for mask in self.solid.values():
            self.prop |= mask
        self.prop = grown(self.prop, PROP_MARGIN)
        self.cells = None

    def mask(self, image, x, y):
        alpha = np.asarray(image)[..., 3] > SOLID
        canvas = np.zeros((HEIGHT, WIDTH), dtype=bool)
        h, w = alpha.shape
        x0, y0 = max(x, 0), max(y, 0)
        x1, y1 = min(x + w, WIDTH), min(y + h, HEIGHT)
        if x0 < x1 and y0 < y1:
            canvas[y0:y1, x0:x1] = alpha[y0 - y : y1 - y, x0 - x : x1 - x]
        return canvas

    def blocked(self, px, py):
        col, row = tile_of(px, py)
        return bool(self.kit.blocked[row, col])

    def touching(self, points):
        return any(self.prop[int(py), int(px)] for px, py in points)

    def hidden(self, points, y):
        for body in self.kit.bodies:
            if body["base"] <= y:
                continue
            mask = self.solid[id(body)]
            if any(mask[int(py), int(px)] for px, py in points):
                return True
        return any(self.cap[int(py), int(px)] for px, py in points)

    def on_floor(self, x, y):
        col, row = tile_of(x, y)
        return 0 <= col < COLS and 0 <= row < ROWS and bool(self.ground[row, col])

    def grounded(self, x, y):
        return any(self.on_floor(x + dx, y) for dx in (-ROOT, 0, ROOT))

    def rooted(self, x, y):
        return all(self.on_floor(x + dx, y) for dx in (-ROOT, 0, ROOT))

    def roomy(self, x, y, body):
        points = [(px, py) for px, py in box_points(x, y, body) if 0 <= px < WIDTH and 0 <= py < HEIGHT]
        if not inside(box_points(x, y, body)):
            return False
        return not any(self.blocked(px, py) for px, py in points) and not self.touching(points)

    def valid(self, x, y, body):
        points = body_points(x, y, body)
        if not self.rooted(x, y):
            return False
        if not inside(points):
            return False
        if not 0 <= y < HEIGHT:
            return False
        if self.blocked(x, y):
            return False
        if any(self.blocked(px, py) for px, py in points if 0 <= px < WIDTH and 0 <= py < HEIGHT):
            return False
        return not self.touching([(px, py) for px, py in points if 0 <= px < WIDTH and 0 <= py < HEIGHT])


def standable(field, x, y, body):
    points = body_points(x, y, body)
    if not (field.grounded(x, y) and inside(points) and 0 <= y < HEIGHT):
        return False
    feet = [(x + dx, y) for dx in range(-body["rx"], body["rx"] + 1, SAMPLE)]
    if any(field.blocked(px, y) for px, _ in feet if 0 <= px < WIDTH):
        return False
    return not field.hidden([(px, py) for px, py in points if 0 <= px < WIDTH and 0 <= py < HEIGHT], y)


def transit(field, x, y, body):
    if not 0 <= y < HEIGHT:
        return False
    feet = [(x + dx, y) for dx in range(-body["rx"], body["rx"] + 1, SAMPLE)]
    return not any(field.blocked(px, y) for px, _ in feet if 0 <= px < WIDTH)


def apart(a, a_body, b, b_body, gap=GAP):
    dx = a[0] - b[0]
    dy = (a[1] + a_body["cy"]) - (b[1] + b_body["cy"])
    rx = a_body["rx"] + b_body["rx"] + gap
    ry = a_body["ry"] + b_body["ry"] + gap
    return (dx / rx) ** 2 + (dy / ry) ** 2 >= 1.0


def lattice(field, body, region=None):
    left, top, right, bottom = region or (0, 0, WIDTH, HEIGHT)
    found = []
    for y in range(top, bottom, STEP):
        for x in range(left, right, STEP):
            if field.valid(x, y, body):
                found.append((x, y))
    return found


def affinity(point, focus, reach):
    distance = math.hypot(point[0] - focus[0], point[1] - focus[1])
    low, high = reach
    if low <= distance <= high:
        return 1.0
    gap = low - distance if distance < low else distance - high
    return math.exp(-((gap / 36.0) ** 2)) * 0.4


def free_of(point, taken, body, other_body, gap=AIR):
    return all(apart(point, body, spot, other_body, gap) for spot in taken)


def clear_of(points, taken, body, other_body, gap=AIR):
    keep = np.ones(len(points), dtype=bool)
    for spot in taken:
        dx = points[:, 0] - spot[0]
        dy = (points[:, 1] + body["cy"]) - (spot[1] + other_body["cy"])
        rx = body["rx"] + other_body["rx"] + gap
        ry = body["ry"] + other_body["ry"] + gap
        keep &= (dx / rx) ** 2 + (dy / ry) ** 2 >= 1.0
    return keep


def far_from(points, taken, distance):
    keep = np.ones(len(points), dtype=bool)
    for spot in taken:
        keep &= np.hypot(points[:, 0] - spot[0], points[:, 1] - spot[1]) >= distance
    return keep


def cluster(rng, field, pool, spots, focus, reach, standing):
    points = np.array(pool)
    free = clear_of(points, spots, RESIDENT, RESIDENT)
    spaced = free & far_from(points, spots, CLUSTER_GAP)
    options = [tuple(int(v) for v in row) for row in points[spaced if spaced.any() else free]]
    if not options:
        return []
    weights = [affinity(p, focus, reach) for p in options]
    centre = rng.choices(options, weights=weights)[0]
    group = [centre]
    for _ in range(rng.choice(CLUSTER_SIZES) - 1):
        for _ in range(24):
            angle = rng.uniform(0, math.tau)
            reach_px = rng.uniform(*MEMBER_REACH)
            point = (int(centre[0] + math.cos(angle) * reach_px) // 2 * 2, int(centre[1] + math.sin(angle) * reach_px * 0.8) // 2 * 2)
            if not field.valid(point[0], point[1], RESIDENT):
                continue
            if free_of(point, spots + group, RESIDENT, RESIDENT) and free_of(point, standing, RESIDENT, TRAINER, POI_AIR):
                group.append(point)
                break
    return group


def attempt(field, pool, look, standing, number):
    rng = random.Random(look.seed + number * 101)
    spots = []
    guard = 0
    while len(spots) < MAX_INSIDE and guard < 400:
        guard += 1
        added = cluster(rng, field, pool, spots, look.focus, look.reach, standing)
        if not added:
            break
        for point in added:
            if len(spots) < MAX_INSIDE:
                spots.append(point)
    return spots


def stranded(rows, standing):
    return cut_off(rows, standing) + lonely(rows, standing, LANE_STOPS)


def trimmed(field, seats, standing):
    kept = list(seats)
    while kept:
        lost = stranded(walk_rows(field, kept), standing)
        if not lost:
            break
        near = lambda seat: math.hypot(seat[0] - lost[0][0], seat[1] - lost[0][1])
        without = lambda seat: len(stranded(walk_rows(field, [other for other in kept if other != seat]), standing))
        kept.remove(min(kept, key=lambda seat: (without(seat), near(seat))))
    return kept


def choose(kit, field=None, standing=(), keep_clear=()):
    field = field or Field(kit)
    look = kit.look
    taken = [*standing, *keep_clear]
    pool = [p for p in lattice(field, RESIDENT) if free_of(p, taken, RESIDENT, TRAINER, POI_AIR)]
    best = []
    for number in range(ATTEMPTS):
        spots = trimmed(field, attempt(field, pool, look, taken, number), standing)
        if len(spots) > len(best):
            best = spots
        if len(best) >= MAX_INSIDE:
            break
    return spread(best, look.focus)


def spread(spots, focus):
    if not spots:
        return []
    remaining = list(spots)
    first = min(remaining, key=lambda p: math.hypot(p[0] - focus[0], p[1] - focus[1]))
    order = [remaining.pop(remaining.index(first))]
    while remaining:
        best = max(remaining, key=lambda p: min(math.hypot(p[0] - q[0], p[1] - q[1]) for q in order))
        order.append(remaining.pop(remaining.index(best)))
    return order


def scaled(body, factor):
    return {"rx": body["rx"] * factor, "ry": body["ry"] * factor, "cy": body["cy"] * factor}


def room_of(field, point, spots, standing):
    best = 1.0
    factor = 1.0
    while factor <= ROOM_MAX:
        body = scaled(RESIDENT, factor)
        clear = field.roomy(point[0], point[1], {"rx": int(body["rx"]), "ry": int(body["ry"]), "cy": int(body["cy"])})
        others = [spot for spot in spots if spot != point]
        clear = clear and all(apart(point, body, spot, RESIDENT, 0) for spot in others)
        clear = clear and all(apart(point, body, trainer, TRAINER, 0) for trainer in standing)
        if not clear:
            break
        best = factor
        factor = round(factor + ROOM_STEP, 2)
    return best


def stand_candidates(box, side, shift):
    left, top, right, bottom = box
    middle = (left + right) // 2
    if side == "below":
        return (middle + shift, bottom + 2), (0, 4)
    if side == "above":
        return (middle + shift, top - 2), (0, -4)
    if side == "left":
        return (left - TRAINER["rx"] - 2, bottom - 4 + shift), (-4, 0)
    return (right + TRAINER["rx"] + 2, bottom - 4 + shift), (4, 0)


def open_ground(field, x, y):
    if not standable(field, x, y, TRAINER):
        return False
    return not field.touching([(px, py) for px, py in box_points(x, y, TRAINER) if 0 <= px < WIDTH and 0 <= py < HEIGHT])


def beside(point, box):
    left, top, right, bottom = box
    x, y = point
    sideways = x + TRAINER["rx"] + PROP_MARGIN <= left or x - TRAINER["rx"] - PROP_MARGIN >= right
    above_or_below = y + PROP_MARGIN <= top or y + TRAINER["cy"] - TRAINER["ry"] - PROP_MARGIN >= bottom
    return sideways or above_or_below


def heeled(field, point, box):
    dx, dy = BEHIND[facing_of(point, box)]
    return any(field.valid(point[0] + dx * reach, point[1] + dy * reach, WALKER) for reach in HEEL_REACH)


def stand_by(field, box, side, taken):
    sides = [side] + [other for other in ("left", "right", "below", "above") if other != side]
    shifts = sorted(range(-48, 49, 8), key=abs)
    plain = None
    for reach in range(0, STAND_REACH, 4):
        for name in sides:
            for shift in shifts:
                (x, y), (dx, dy) = stand_candidates(box, name, shift)
                point = (int(x + dx * reach / 4), int(y + dy * reach / 4))
                if not beside(point, box) or not field.rooted(*point) or not standable(field, point[0], point[1], TRAINER):
                    continue
                if not free_of(point, taken, TRAINER, TRAINER, 6):
                    continue
                if heeled(field, point, box):
                    return point
                plain = plain or point
    return plain


def facing_of(point, box):
    left, top, right, bottom = box
    dx = min(max(point[0], left), right) - point[0]
    dy = min(max(point[1] - TRAINER["ry"], top), bottom) - (point[1] - TRAINER["ry"])
    if abs(dx) > abs(dy):
        return "right" if dx > 0 else "left"
    return "down" if dy > 0 else "up"


def prop_pois(kit, field, specs):
    found = []
    for spec in specs:
        box = kit.bounds(spec["prop"])
        stood = stand_by(field, box, spec["side"], [(p["x"], p["y"]) for p in found])
        if stood is None:
            raise SystemExit(f"{kit.look.id}: nowhere to stand {spec['side']} of {spec['prop']}")
        x, y = stood
        found.append({"name": spec["name"], "x": x, "y": y, "row": FACES[facing_of((x, y), box)]})
    return found


def seat_pois(field, seats, pois):
    found = []
    taken = [(p["x"], p["y"]) for p in pois]
    rows = walk_rows(field, seats)
    start = near_open(rows, taken[0])
    linked = reached(rows, start) if start else set()
    for seat in sorted(seats, key=lambda seat: min([math.hypot(seat[0] - x, seat[1] - y) for x, y in taken] or [999]), reverse=True):
        if len(found) >= SEAT_POIS:
            break
        for sign, face in ((-1, "right"), (1, "left")):
            point = (seat[0] + sign * (RESIDENT["rx"] + TRAINER["rx"] + 6), seat[1])
            if not open_ground(field, point[0], point[1]):
                continue
            if not all(apart(point, TRAINER, other, RESIDENT, 4) for other in seats if other != seat):
                continue
            if not free_of(point, taken, TRAINER, TRAINER, POI_APART - 2 * TRAINER["rx"]):
                continue
            if near_open(rows, point) not in linked or stops_within(rows, taken + [point], point) < MIN_STOPS:
                continue
            found.append({"name": "seat", "x": point[0], "y": point[1], "row": FACES[face]})
            taken.append(point)
            break
    return found


def room_around(field, poi):
    ways = (step * math.tau / HEEL_WAYS for step in range(HEEL_WAYS))
    return sum(any(field.valid(int(poi["x"] + math.cos(way) * reach), int(poi["y"] + math.sin(way) * reach), WALKER) for reach in HEEL_REACH) for way in ways)


def homes_of(pois, rows, field):
    standing = [(p["x"], p["y"]) for p in pois]
    linked = [p for p in pois if stops_within(rows, standing, (p["x"], p["y"])) >= MIN_STOPS] or pois
    room = {id(p): room_around(field, p) for p in linked}
    roomy = [p for p in linked if room[id(p)] >= ROOMY]
    pool = roomy if len(roomy) >= TRAINERS else sorted(linked, key=lambda p: room[id(p)], reverse=True)[:TRAINERS]
    chosen = [pool[0]]
    while len(chosen) < min(TRAINERS, len(pool)):
        rest = [p for p in pool if p not in chosen]
        chosen.append(max(rest, key=lambda p: min(math.hypot(p["x"] - q["x"], p["y"] - q["y"]) for q in chosen)))
    return chosen


def walk_grid(field):
    if field.cells is None:
        field.cells = np.array([[transit(field, i * CELL + CELL // 2, j * CELL + CELL // 2, WALKER) for i in range(GRID[0])] for j in range(GRID[1])])
    return field.cells


def walk_rows(field, seats):
    open_cells = walk_grid(field).copy()
    xs, ys = np.meshgrid(np.arange(GRID[0]) * CELL + CELL // 2, np.arange(GRID[1]) * CELL + CELL // 2)
    for sx, sy in seats:
        dx = (xs - sx) / (RESIDENT["rx"] + WALKER["rx"] + SEAT_PAD)
        dy = ((ys + WALKER["cy"]) - (sy + RESIDENT["cy"])) / (RESIDENT["ry"] + WALKER["ry"] + SEAT_PAD)
        open_cells &= dx**2 + dy**2 >= 1.0
    return ["".join("1" if cell else "0" for cell in row) for row in open_cells]


def cell_of(point):
    return int(point[0] // CELL), int(point[1] // CELL)


def near_open(rows, point):
    col, row = cell_of(point)
    around = [(col + dc, row + dr) for dr in (0, -1, 1) for dc in (0, -1, 1)]
    return next(((c, r) for c, r in around if 0 <= c < GRID[0] and 0 <= r < GRID[1] and rows[r][c] == "1"), None)


def reached(rows, start):
    seen = {start}
    queue = [start]
    def open_at(col, row):
        return 0 <= col < GRID[0] and 0 <= row < GRID[1] and rows[row][col] == "1"

    for c, r in queue:
        for dc in (-1, 0, 1):
            for dr in (-1, 0, 1):
                nc, nr = c + dc, r + dr
                if (nc, nr) in seen or not open_at(nc, nr):
                    continue
                if dc != 0 and dr != 0 and not (open_at(c + dc, r) and open_at(c, r + dr)):
                    continue
                seen.add((nc, nr))
                queue.append((nc, nr))
    return seen


def costs_from(rows, start):
    def open_at(col, row):
        return 0 <= col < GRID[0] and 0 <= row < GRID[1] and rows[row][col] == "1"

    best = {start: 0.0}
    queue = [(0.0, start)]
    while queue:
        cost, (c, r) = heapq.heappop(queue)
        if cost > best[(c, r)]:
            continue
        for dc in (-1, 0, 1):
            for dr in (-1, 0, 1):
                nc, nr = c + dc, r + dr
                if (dc, dr) == (0, 0) or not open_at(nc, nr):
                    continue
                if dc != 0 and dr != 0 and not (open_at(c + dc, r) and open_at(c, r + dr)):
                    continue
                total = cost + CELL * math.hypot(dc, dr)
                if total < best.get((nc, nr), math.inf):
                    best[(nc, nr)] = total
                    heapq.heappush(queue, (total, (nc, nr)))
    return best


def stops_within(rows, standing, home, cap=WALK_CAP):
    start = near_open(rows, home)
    if start is None:
        return 0
    best = costs_from(rows, start)
    count = 0
    for point in standing:
        if point == home:
            continue
        goal = near_open(rows, point)
        if goal is not None and best.get(goal, math.inf) <= cap:
            count += 1
    return count


def lonely(rows, standing, need):
    wanted = min(need, len(standing) - 1)
    return [point for point in standing if stops_within(rows, standing, point) < wanted]


def cut_off(rows, standing):
    if not standing:
        return []
    starts = [near_open(rows, point) for point in standing]
    best = []
    for start in starts:
        linked = reached(rows, start) if start else set()
        lost = [point for point, other in zip(standing, starts) if other is None or other not in linked]
        if not best or len(lost) < len(best):
            best = lost
    return best


def tile_reach(blocked, start, goals):
    col, row = tile_of(*start)
    seen = {(col, row)}
    queue = [(col, row)]
    for c, r in queue:
        for dc, dr in ((0, -1), (1, 0), (0, 1), (-1, 0)):
            nc, nr = c + dc, r + dr
            if 0 <= nc < COLS and 0 <= nr < ROWS and not blocked[nr, nc] and (nc, nr) not in seen:
                seen.add((nc, nr))
                queue.append((nc, nr))
    return [goal for goal in goals if tile_of(*goal) not in seen]


def problems(kit, seats, pois, trainers, rows, field=None):
    field = field or Field(kit)
    found = []
    if not MIN_INSIDE <= len(seats) <= MAX_INSIDE:
        found.append(f"{len(seats)} inside seats, need {MIN_INSIDE} to {MAX_INSIDE}")
    if len(trainers) != TRAINERS:
        found.append(f"{len(trainers)} trainer spots, need {TRAINERS}")
    if len(pois) < MIN_POIS:
        found.append(f"{len(pois)} points of interest, need {MIN_POIS}")
    for point in seats:
        if not field.valid(point[0], point[1], RESIDENT):
            found.append(f"seat {point} is blocked, outside or touching a prop")
    standing = [(p["x"], p["y"]) for p in pois]
    for point in standing:
        if not standable(field, point[0], point[1], TRAINER):
            found.append(f"point of interest {point} is blocked, outside or behind a prop")
    people = [(p, RESIDENT) for p in seats] + [(p, TRAINER) for p in standing]
    for i, (a, a_body) in enumerate(people):
        for b, b_body in people[i + 1 :]:
            if not apart(a, a_body, b, b_body, 0) and (a_body is RESIDENT or b_body is RESIDENT):
                found.append(f"{a} overlaps {b}")
    if kit.blocked[tile_of(*EXIT)[1], tile_of(*EXIT)[0]]:
        found.append("the exit tile is blocked")
    found.extend(f"{point} cannot reach the exit" for point in tile_reach(kit.blocked, EXIT, [tuple(p) for p in seats] + standing))
    found.extend(f"{point} cannot be walked to" for point in cut_off(rows, standing))
    found.extend(f"{point} has fewer than {MIN_STOPS} stops in reach" for point in lonely(rows, standing, MIN_STOPS))
    return found
