from collections import namedtuple
from contextlib import contextmanager

import numpy as np

import lattice
import props
import measure
import tentspot
from cells import dilate, erode

Violation = namedtuple("Violation", "rule tile message")

WALK_SHARE = (0.36, 0.56)
NARROW_WIDTH = 3
NARROW_PIECE = 6
NARROW_SHARE = 0.08
EDGE_MARGIN = 3
EDGE_LIMITS = {"cliff": (16, 0.40, 0.12), "forest": (16, 0.50, 0.15)}
SIDE_DEPTH = (4, 6)
DEEP_SIDES = 2
DEEP_REACH = 12
CLEARING_WIDTH = 8
CLEARING_AREA = 64
CLEARING_COUNT = (2, 8)
NECK_MIN = 3
BOX_FILL = 0.9
BOX_AREA = 30
TOP_AREA = 24
STAIR_TOP = 30
CAVE_REACH = 2
FOREST_BLOCK = 16
FOREST_SIZE = (6, 4)
STRAY_CAP = 2
TALL_SHARE = (0.12, 0.25)
TALL_MIN = 12
TALL_BOX = (24, 0.9)
TALL_CONTACT = (0.2, 0.35)
TALL_THICK = 3
TALL_THIN_SHARE = 1 / 3
BARE_TOP = 60
BALLS = (3, 6)
BALL_APART = 6
EXIT_REACH = 6
EXITS = 2
CLEAR_BAND = 2
CLEAR_SIDES = 3
ROCK_KINDS = 4
SPAN_RUN = 7
CRUMB = 12
PATCH_BOX = (30, 0.9)
TRACK_WIDTH = (2, 5)
TRACK_FIT = 0.9
WATER_FILL = 0.85
WATER_CLUSTER = (2, 4)
WATER_ROCK_SPREAD = 3
DEEP_SHARE = 0.15
SHORE_STEPS = 12
SHORE_RUN = 14
BAY = 5
HEADLAND = 4
BEACH_DEPTH = (3, 6)
BEACH_SHARE = 0.5
POND_CONTACT = 0.2
DRIFT = (6, 15)
MEADOW_DRIFT = (6, 10**6)
MASS_FREE = 24
LIP_EDGE = 2
PEN_ROOM = 6
GATE_REACH = 2
DECK_WATER = 4
DRESS_REACH = 2
FARM_REACH = 2
BIG_ROLES = ("big", "landmark")
LANDMARK_ROLES = ("big", "landmark", "bridge")
ANCHOR_REACH = {"rock": 1, "fence": 1, "board": 2, "flower": 2, "log": 1, "ledge": 1}
NOOK_STRIP = 3
NOOK_SHARE = 0.6
NOOK_SIDES = 2
PAIR_DIFFERENCE = 0.22
CAMP_APART = 10
PATH_FREE_SHARE = 0.5

PLAIN_KINDS = ".,;sd"
BIG_NEEDED = True
CLUSTER_MIX = True
PATCH_SHARE = (0.08, 0.3)
PATCH_COUNT = 3
PATCH_KINDS = ",;di"
PREFIXES = (("rock", ("rock", "stones", "pebbles", "ice-boulder", "cave-boulder", "stalagmite", "crystal", "scorched", "black-boulder", "desert-", "lava-")), ("decal", ("stain-", "moss-", "ice-crack")), ("ledge", ("ledge-",)), ("fence", ("fence", "picket")), ("board", ("noticeboard",)), ("log", ("log",)))


def first(cells):
    found = np.argwhere(cells)
    return (int(found[0][1]), int(found[0][0])) if len(found) else (0, 0)


def runs_inside(mass):
    rows, cols = mass.shape
    found = []
    for direction, (x, y), n in measure.edge_runs(mass):
        span = (x, y, n, 1) if direction in ("north", "south") else (x, y, 1, n)
        x0, y0, w, h = span
        if EDGE_MARGIN <= y0 and y0 + h <= rows - EDGE_MARGIN and EDGE_MARGIN <= x0 and x0 + w <= cols - EDGE_MARGIN:
            found.append(((x, y), n))
    return found


def edge_violations(label, mass):
    longest, over6, over12 = EDGE_LIMITS[label]
    runs = runs_inside(mass)
    if not runs:
        return []
    total = sum(n for _, n in runs)
    found = []
    tile, top = max(runs, key=lambda item: item[1])
    if top > longest:
        found.append(Violation(2, tile, f"{label} edge runs straight for {top} tiles, limit {longest}"))
    for limit, share in ((6, over6), (12, over12)):
        got = sum(n for _, n in runs if n > limit) / total
        if got > share:
            found.append(Violation(2, tile, f"{label} edges: {got:.0%} of their length runs straight past {limit} tiles, limit {share:.0%}"))
    return found


def side_depths(walk):
    rows, cols = walk.shape
    return {
        "top": [int(np.argmax(walk[:, x])) for x in range(cols)],
        "bottom": [int(np.argmax(walk[::-1, x])) for x in range(cols)],
        "left": [int(np.argmax(walk[y])) for y in range(rows)],
        "right": [int(np.argmax(walk[y, ::-1])) for y in range(rows)],
    }


def silhouette(plan):
    found = []
    walk = plan.walk
    share = float(walk.mean())
    if not WALK_SHARE[0] <= share <= WALK_SHARE[1]:
        found.append(Violation(2, (0, 0), f"walkable share {share:.1%} outside {WALK_SHARE[0]:.0%}-{WALK_SHARE[1]:.0%}"))
    if plan.pockets:
        found.append(Violation(2, first(plan.pocket_cells), f"{plan.pockets} walkable tiles are cut off from the camp exit"))
    widths = measure.local_width(walk)
    narrow = walk & (widths < NARROW_WIDTH)
    for piece in measure.pieces(narrow):
        if piece.sum() > NARROW_PIECE:
            found.append(Violation(2, first(piece), f"corridor narrower than {NARROW_WIDTH} for {int(piece.sum())} tiles"))
    if narrow.sum() / walk.sum() > NARROW_SHARE:
        found.append(Violation(2, first(narrow), f"{narrow.sum() / walk.sum():.0%} of the walkable ground is narrower than {NARROW_WIDTH}"))
    found += edge_violations("cliff", plan.mass)
    found += edge_violations("forest", plan.forest)
    depths = side_depths(walk)
    for side, values in depths.items():
        if len(set(values)) < SIDE_DEPTH[0] or max(values) < SIDE_DEPTH[1]:
            found.append(Violation(2, (0, 0), f"{side} border depth is too even: {len(set(values))} distinct values, deepest {max(values)}"))
    if sum(max(values) >= DEEP_REACH for values in depths.values()) < DEEP_SIDES:
        found.append(Violation(2, (0, 0), f"fewer than {DEEP_SIDES} masses reach {DEEP_REACH} tiles into the map"))
    cores = [p for p in measure.pieces(widths >= CLEARING_WIDTH) if p.sum() >= CLEARING_AREA]
    if not CLEARING_COUNT[0] <= len(cores) <= CLEARING_COUNT[1]:
        found.append(Violation(2, (0, 0), f"{len(cores)} clearings of {CLEARING_AREA}+ tiles, want {CLEARING_COUNT[0]}-{CLEARING_COUNT[1]}"))
    elif neck(walk, widths, cores) < NECK_MIN:
        found.append(Violation(2, first(cores[0]), f"the two largest clearings are joined by a neck narrower than {NECK_MIN}"))
    return found


def neck(walk, widths, cores):
    cores = sorted(cores, key=lambda p: -p.sum())
    start = first(cores[0])
    for width in range(CLEARING_WIDTH, 0, -1):
        if (measure.reach(walk & (widths >= width), start) & cores[1]).any():
            return width
    return 0


def thick(mass):
    return mass & ~dilate(erode(mass))


def wall_rules(plan):
    found = []
    if int(plan.levels.max()) < plan.data["tiers"]:
        found.append(Violation(3, (0, 0), f"walls stack {int(plan.levels.max())} tiers, want {plan.data['tiers']}"))
    return found + cave_violations(plan)


def cliff_rules(plan):
    found = []
    mass = plan.mass
    if not mass.any():
        return found
    rows, cols = mass.shape
    for piece in measure.pieces(mass):
        ys, xs = np.nonzero(piece)
        if not (ys.min() == 0 or xs.min() == 0 or ys.max() == rows - 1 or xs.max() == cols - 1):
            found.append(Violation(3, first(piece), "cliff is a free-standing box: it touches no map edge"))
        elif piece.sum() >= BOX_AREA and measure.fill_ratio(piece) >= BOX_FILL:
            found.append(Violation(3, first(piece), f"cliff mass fills {measure.fill_ratio(piece):.0%} of its bounding box"))
    slivers = thick(mass)
    if slivers.any():
        found.append(Violation(3, first(slivers), "cliff is thinner than 3 tiles here"))
    if int(plan.levels.max()) < plan.data["tiers"]:
        found.append(Violation(3, (0, 0), f"cliffs stack {int(plan.levels.max())} tiers, want {plan.data['tiers']}"))
    found += top_violations(plan)
    found += stair_violations(plan)
    found += cave_violations(plan)
    return found


def top_violations(plan):
    found = []
    held = np.zeros(plan.shape, dtype=bool)
    for placed in plan.placed:
        held |= placed.foot | placed.art
    held |= plan.stamped | plan.tall
    for char, cells in plan.top_ground.items():
        if char != ".":
            held |= cells
    for piece in measure.pieces(plan.cap & ~plan.tops):
        if piece.sum() >= TOP_AREA and not (piece & held).any():
            found.append(Violation(3, first(piece), "cliff top carries nothing"))
    bare = plan.cap & ~dilate(held)
    for piece in measure.pieces(bare):
        if piece.sum() > BARE_TOP:
            found.append(Violation(3, first(piece), f"bare cliff top of {int(piece.sum())} tiles, limit {BARE_TOP}"))
    return found


def stair_violations(plan):
    found = []
    pieces = measure.pieces(plan.tops)
    for x, y, width in plan.stair_spans():
        reached = [p for p in pieces if p[:y, x : x + width].any() and dilate(p)[y : y + 2, x : x + width].any()]
        top = max([int(p.sum()) for p in reached], default=0)
        if top < STAIR_TOP:
            found.append(Violation(3, (x, y), f"stairs climb onto a top of {top} walkable tiles, need {STAIR_TOP}"))
        if not plan.walk[y + 2 : y + 3, x : x + width].all():
            found.append(Violation(3, (x, y + 2), "no walkable ground at the foot of the stairs"))
    return found


def cave_violations(plan):
    found = []
    for x, y in plan.mouths:
        if not plan.mass[y : y + 3, max(x - CAVE_REACH, 0) : x + 3 + CAVE_REACH].all():
            found.append(Violation(3, (x, y), "cave mouth is not set in a cliff wall"))
        if not plan.walk[y + 3 : y + 5, x : x + 3].all():
            found.append(Violation(3, (x, y + 3), "no walkable ground in front of the cave mouth"))
    return found


def forest_rules(plan):
    found = []
    cells = plan.forest
    if not cells.any():
        return found
    if (plan.forest_even & plan.forest_odd).any():
        found.append(Violation(4, first(plan.forest_even & plan.forest_odd), "forest cell painted on both tree grids"))
    tall = plan.slot_rows
    for phase, own in ((0, plan.forest_even), (1, plan.forest_odd)):
        loose = lattice.uncovered(own, phase, tall)
        if loose.any():
            found.append(Violation(4, first(loose), f"forest cell is not part of a whole 2 x {tall} tree slot on its grid: the tree would be cut"))
    if (cells & (plan.mass | plan.wet | plan.camp_rect)).any():
        found.append(Violation(4, first(cells & (plan.mass | plan.wet | plan.camp_rect)), "forest overlaps cliff, water or camp"))
    strays = 0
    for piece in measure.pieces(cells):
        ys, xs = np.nonzero(piece)
        width, height = np.ptp(xs) + 1, np.ptp(ys) + 1
        if piece.sum() < FOREST_BLOCK:
            strays += 1
        elif width < FOREST_SIZE[0] or height < FOREST_SIZE[1]:
            found.append(Violation(4, first(piece), f"forest block {width}x{height} is smaller than {FOREST_SIZE[0]}x{FOREST_SIZE[1]}"))
    if strays > STRAY_CAP:
        found.append(Violation(4, (0, 0), f"{strays} stray trees, cap {STRAY_CAP}"))
    found += lattice_violations(plan)
    return found


def lattice_violations(plan):
    found = []
    for tree in plan.planted:
        if tree.col % lattice.SLOT != tree.phase or tree.foot % tree.tall:
            found.append(Violation(4, (tree.col, tree.foot), "tree is off the tree grid"))
    return found


def contact(piece, plan):
    return measure.outline_contact(piece, plan.blocked | plan.wet)


def tall_rules(plan):
    cells = plan.tall & ~plan.blocked
    if not cells.any():
        return []
    found = []
    share = float((cells & plan.walk).sum() / plan.walk.sum())
    if not TALL_SHARE[0] <= share <= TALL_SHARE[1]:
        found.append(Violation(5, (0, 0), f"tall grass is {share:.1%} of the walkable ground, want {TALL_SHARE[0]:.0%}-{TALL_SHARE[1]:.0%}"))
    stray = cells & (plan.beach | plan.track | plan.wet)
    if stray.any():
        found.append(Violation(5, first(stray), "tall grass on beach, path or water"))
    touches = []
    for piece in measure.pieces(cells):
        area = int(piece.sum())
        if area < TALL_MIN:
            found.append(Violation(5, first(piece), f"tall grass patch of {area} tiles, minimum {TALL_MIN}"))
        if area >= TALL_BOX[0] and measure.fill_ratio(piece) >= TALL_BOX[1]:
            found.append(Violation(5, first(piece), f"tall grass patch fills {measure.fill_ratio(piece):.0%} of its bounding box"))
        thin = float((piece & (measure.local_width(piece) < TALL_THICK)).sum() / area)
        if thin > TALL_THIN_SHARE:
            found.append(Violation(5, first(piece), f"tall grass patch is thinner than {TALL_THICK} over {thin:.0%} of its length, limit {TALL_THIN_SHARE:.0%}"))
        touches.append(contact(piece, plan))
        if touches[-1] < TALL_CONTACT[0]:
            found.append(Violation(5, first(piece), f"only {touches[-1]:.0%} of this tall grass patch leans on a wall, minimum {TALL_CONTACT[0]:.0%}"))
    if touches and float(np.median(touches)) < TALL_CONTACT[1]:
        found.append(Violation(5, (0, 0), f"median wall contact of tall grass {np.median(touches):.0%}, minimum {TALL_CONTACT[1]:.0%}"))
    if not spans_neck(plan, cells):
        found.append(Violation(5, (0, 0), "no tall grass patch spans a neck"))
    return found


def spans_neck(plan, cells):
    walk = plan.walk
    for grid, line_cells in ((walk, cells), (walk.T, cells.T)):
        for y in range(grid.shape[0]):
            for start, length in measure.runs_of(grid[y]):
                if length <= SPAN_RUN and line_cells[y, start : start + length].all():
                    return True
    return False


def ground_rules(plan):
    found = []
    for char in ",;sdi":
        cells = plan.cells[char]
        for piece in measure.pieces(cells):
            area = int(piece.sum())
            if area < CRUMB:
                found.append(Violation(6, first(piece), f"'{char}' patch of {area} tiles is a crumb"))
            elif area >= PATCH_BOX[0] and measure.fill_ratio(piece) >= PATCH_BOX[1]:
                found.append(Violation(6, first(piece), f"'{char}' patch fills {measure.fill_ratio(piece):.0%} of its bounding box"))
    return found


def path_rules(plan):
    cells = plan.track
    if not cells.any():
        return []
    found = []
    systems = measure.pieces(dilate(dilate(cells)) & (cells | dilate(dilate(cells))))
    if len(systems) > 1:
        found.append(Violation(7, first(cells), f"{len(systems)} separate path systems, limit 1"))
    near = destinations(plan)
    for piece in measure.pieces(cells):
        reached = [name for name, area in near.items() if (dilate(dilate(piece)) & area).any()]
        if len(reached) < 2:
            found.append(Violation(7, first(piece), f"path joins {reached or 'nothing'}, it must join the camp and an exit or the landmark"))
    widths = measure.local_width(cells)[cells]
    fit = float(((widths >= TRACK_WIDTH[0]) & (widths <= TRACK_WIDTH[1] + 1)).mean())
    if fit < TRACK_FIT:
        found.append(Violation(7, first(cells), f"only {fit:.0%} of the path is {TRACK_WIDTH[0]}-{TRACK_WIDTH[1]} wide"))
    return found


def destinations(plan):
    out = {"camp": plan.camp_rect}
    landmark = np.zeros(plan.shape, dtype=bool)
    for x, y in plan.mouths:
        landmark[y + 3 : y + 6, x - 1 : x + 4] = True
    for role in LANDMARK_ROLES:
        for placed in of_role(plan, role):
            landmark |= dilate(placed.art)
    for x, y, width in plan.stair_spans():
        landmark[y + 2 : y + 4, x : x + width] = True
    for x, y0, y1 in plan.bridges():
        landmark[y0 - 1 : y1 + 2, x : x + 3] = True
    out["landmark"] = landmark
    edge = np.zeros(plan.shape, dtype=bool)
    edge[:5] = edge[-5:] = True
    edge[:, :5] = edge[:, -5:] = True
    out["exit"] = edge & plan.walk
    return out


def water_rules(plan):
    if not plan.water.any():
        return []
    found = []
    rows, cols = plan.shape
    for piece in measure.pieces(plan.water):
        if piece.sum() >= 20 and measure.fill_ratio(piece) >= WATER_FILL:
            found.append(Violation(8, first(piece), f"water body fills {measure.fill_ratio(piece):.0%} of its bounding box"))
    land = measure.pieces(~plan.water)
    for piece in land:
        ys, xs = np.nonzero(piece)
        if ys.min() > 0 and xs.min() > 0 and ys.max() < rows - 1 and xs.max() < cols - 1 and piece.sum() >= 4:
            found.append(Violation(8, first(piece), "water rings an island: no ring moats"))
    streams = [p for p in measure.pieces(plan.water) if (p & plan.river).any()]
    sea = [p for p in measure.pieces(plan.water) if touches_edge(p) and not (p & plan.river).any()]
    for piece in measure.pieces(plan.water):
        if not touches_edge(piece) and not any((piece & s).any() for s in streams) and piece.sum() >= 20 and contact(piece, plan) < POND_CONTACT:
            found.append(Violation(8, first(piece), "pond leans on no cliff or forest"))
    if plan.deep.any():
        if (dilate(plan.deep) & ~plan.water).any():
            found.append(Violation(8, first(dilate(plan.deep) & ~plan.water), "deep water touches land: no shallow band"))
        if plan.deep.sum() < DEEP_SHARE * plan.water.sum():
            found.append(Violation(8, first(plan.deep), f"deep water is under {DEEP_SHARE:.0%} of the water"))
    for piece in sea:
        found += shore_violations(plan, piece)
    found += rock_violations(plan)
    return found


def touches_edge(piece):
    rows, cols = piece.shape
    return bool(piece[0].any() or piece[-1].any() or piece[:, 0].any() or piece[:, -1].any())


def shore_profile(piece):
    rows, cols = piece.shape
    return np.array([int(np.argmax(piece[:, x])) if piece[:, x].any() else rows for x in range(cols)])


def shore_violations(plan, piece):
    found = []
    shore = shore_profile(piece)
    steps = shore[1:] != shore[:-1]
    if int(steps.sum()) < SHORE_STEPS:
        found.append(Violation(8, (0, 0), f"shore steps {int(steps.sum())} times, minimum {SHORE_STEPS}"))
    runs = np.diff(np.flatnonzero(np.concatenate(([True], steps, [True]))))
    if int(runs.max()) > SHORE_RUN:
        found.append(Violation(8, (0, 0), f"shore runs straight for {int(runs.max())} tiles, limit {SHORE_RUN}"))
    left = np.maximum.accumulate(shore)
    right = np.maximum.accumulate(shore[::-1])[::-1]
    bays = np.minimum(left, right) - shore
    lows = np.minimum.accumulate(shore)
    lows_right = np.minimum.accumulate(shore[::-1])[::-1]
    heads = shore - np.maximum(lows, lows_right)
    if bays.max() < BAY:
        found.append(Violation(8, (0, 0), f"no bay: the shore never bites {BAY} tiles in"))
    if heads.max() < HEADLAND:
        found.append(Violation(8, (int(heads.argmax()), int(shore[heads.argmax()])), f"no headland standing {HEADLAND} tiles out"))
    depths = beach_depths(plan, piece)
    if depths:
        middle = float(np.median(depths))
        if not BEACH_DEPTH[0] <= middle <= BEACH_DEPTH[1]:
            found.append(Violation(8, (0, 0), f"beach is {middle:.1f} tiles deep, want {BEACH_DEPTH[0]}-{BEACH_DEPTH[1]}"))
    else:
        found.append(Violation(8, (0, 0), "sea has no beach"))
    return found


def beach_depths(plan, piece):
    rows, cols = plan.shape
    depths = []
    shore_pairs = 0
    for y, x in np.argwhere(piece):
        for dx, dy in measure.STEPS:
            nx, ny = x + dx, y + dy
            if not (0 <= nx < cols and 0 <= ny < rows) or plan.water[ny, nx]:
                continue
            shore_pairs += 1
            run = 0
            while 0 <= nx < cols and 0 <= ny < rows and plan.beach[ny, nx]:
                run += 1
                nx, ny = nx + dx, ny + dy
            if run:
                depths.append(run)
    if shore_pairs and len(depths) / shore_pairs < BEACH_SHARE:
        return []
    return depths


def rock_violations(plan):
    clusters = plan.data["afloat"]
    if not clusters:
        return []
    found = []
    depths = []
    for cluster in clusters:
        if not WATER_CLUSTER[0] <= len(cluster) <= WATER_CLUSTER[1]:
            found.append(Violation(8, tuple(cluster[0][1:]), f"sea rock cluster of {len(cluster)}, want {WATER_CLUSTER[0]}-{WATER_CLUSTER[1]}"))
        if CLUSTER_MIX and (len({pid for pid, _, _ in cluster}) < 2 or len({y for _, _, y in cluster}) < 2):
            found.append(Violation(8, tuple(cluster[0][1:]), "sea rock cluster is not mixed in size and depth"))
        x, y = cluster[0][1], cluster[0][2]
        distance = measure.distance_inside(plan.water)
        depths.append(int(distance[y, x]))
    if len(clusters) > 1 and max(depths) - min(depths) < WATER_ROCK_SPREAD:
        found.append(Violation(8, tuple(clusters[0][0][1:]), "sea rock clusters all sit at the same depth"))
    return found


def kind_of(pid):
    for name, prefixes in PREFIXES:
        if pid.startswith(prefixes):
            return name
    return None


def anchor_cells(plan, kind):
    walls = plan.mass | plan.forest | plan.wet
    if kind == "rock":
        return walls | plan.tall
    if kind == "board":
        return plan.track | plan.camp_ground | plan.camp_rect
    if kind == "flower":
        return walls | plan.track | plan.camp_rect
    return walls


def reach_of(placed, steps):
    reach = placed.art
    for _ in range(steps):
        reach = dilate(reach)
    return reach


def prop_rules(plan):
    found = [Violation(9, (x, y), f"{pid} could not be placed here") for pid, x, y in plan.skipped]
    for placed in plan.placed:
        if placed.group != "prop":
            continue
        kind = kind_of(placed.pid)
        if kind is None:
            found.append(Violation(9, (placed.x, placed.y), f"{placed.pid} has no anchor rule"))
            continue
        if kind != "decal" and not (reach_of(placed, ANCHOR_REACH[kind]) & anchor_cells(plan, kind)).any():
            found.append(Violation(9, (placed.x, placed.y), f"{placed.pid} stands with nothing to lean on"))
        if kind == "log" and not placed.pid.startswith(("log-pair", "log-stand")):
            found.append(Violation(9, (placed.x, placed.y), "lone log"))
    found += setpiece_rules(plan)
    found += drift_violations(plan)
    return found


def of_role(plan, role):
    return [p for p in plan.placed if p.group == role]


def setpiece_rules(plan):
    found = []
    walls = plan.mass | plan.forest | plan.wet
    for placed in of_role(plan, "rock"):
        if not (placed.foot <= plan.cap).all() and not (reach_of(placed, 1) & (walls | plan.tall)).any():
            found.append(Violation(9, (placed.x, placed.y), f"{placed.pid} stands with nothing to lean on"))
    found += rock_variety(plan)
    found += ball_violations(plan)
    found += portal_violations(plan)
    found += fence_violations(plan, walls)
    found += sign_violations(plan)
    found += bridge_violations(plan)
    found += farm_violations(plan, walls)
    found += lip_violations(plan)
    if BIG_NEEDED and not any(of_role(plan, role) for role in BIG_ROLES):
        found.append(Violation(9, (0, 0), "map has no big element"))
    exits = len(of_role(plan, "portal")) + len(of_role(plan, "ladder")) + len(plan.mouths) + len(plan.bridges()) + len(plan.hbridges()) + len(of_role(plan, "bridge"))
    if exits < EXITS:
        found.append(Violation(9, (0, 0), f"{exits} exits that look like exits, want {EXITS}"))
    return found


def rock_parts(plan):
    out = []
    for placed in of_role(plan, "rock"):
        out += [(part, placed.x + dx, placed.y + dy) for part, dx, dy in props.parts(placed.pid)]
    return out


def rock_variety(plan):
    parts = rock_parts(plan)
    found = []
    if len({part for part, _, _ in parts}) < ROCK_KINDS:
        found.append(Violation(9, (0, 0), f"rocks use {len({part for part, _, _ in parts})} sprites, want {ROCK_KINDS}"))
    for i, (part, x, y) in enumerate(parts):
        for other, ox, oy in parts[i + 1 :]:
            if other == part and max(abs(ox - x), abs(oy - y)) <= 3 and (ox, oy) != (x, y):
                found.append(Violation(9, (x, y), f"{part} twice side by side"))
    return found


def ball_violations(plan):
    balls = of_role(plan, "ball")
    found = []
    if not BALLS[0] <= len(balls) <= BALLS[1]:
        found.append(Violation(9, (0, 0), f"{len(balls)} item balls, want {BALLS[0]}-{BALLS[1]}"))
    pockets = plan.mass | plan.forest | plan.wet | plan.tall
    for i, ball in enumerate(balls):
        spot = (ball.x, ball.y)
        if (ball.art & (plan.track | plan.clearing)).any():
            found.append(Violation(9, spot, "item ball on a path or in the camp"))
        if not (reach_of(ball, 2) & pockets).any():
            found.append(Violation(9, spot, "item ball stands in the open: it belongs in a pocket, behind tall grass or on a top"))
        for other in balls[i + 1 :]:
            near = max(abs(other.x - ball.x), abs(other.y - ball.y))
            aligned = (other.x == ball.x or other.y == ball.y) and near <= 3 * BALL_APART
            if near < BALL_APART or aligned:
                found.append(Violation(9, spot, "item balls in a row or too close"))
    return found


def passage_columns(plan, placed):
    ys, xs = np.nonzero(placed.art)
    foot_row = int(ys.max())
    return [int(x) for x in range(int(xs.min()), int(xs.max()) + 1) if not placed.foot[foot_row, x] and placed.art[foot_row, x]], foot_row + 1


def portal_violations(plan):
    found = []
    rows, cols = plan.shape
    for placed in of_role(plan, "portal"):
        ys, xs = np.nonzero(placed.art)
        spot = (placed.x, placed.y)
        if min(xs.min(), ys.min(), cols - 1 - xs.max(), rows - 1 - ys.max()) > EXIT_REACH:
            found.append(Violation(9, spot, f"{placed.pid} is not on a map exit: it stands more than {EXIT_REACH} tiles from every edge"))
        if len(placed.pid) and placed.foot.any():
            passage, row = passage_columns(plan, placed)
            if passage and row < rows and not any(plan.walk[row, c] for c in passage):
                found.append(Violation(9, spot, f"no walkable ground in front of the {placed.pid} passage"))
    return found


def pen_violations(plan, placed):
    found = []
    spot = (placed.x, placed.y)
    pen = placed.pen
    if int((pen.inside & plan.walk).sum()) < PEN_ROOM:
        found.append(Violation(9, spot, f"pen has fewer than {PEN_ROOM} walkable tiles inside: its gate is blocked or cut off"))
    outside = dilate(pen.gate) & plan.walk & ~pen.inside & ~placed.art
    if not outside.any():
        found.append(Violation(9, spot, "pen gate opens onto no walkable ground"))
    if (dilate(dilate(pen.gate)) & plan.mass & ~plan.cap).any():
        found.append(Violation(9, spot, "pen gate opens onto a cliff face"))
    return found


def fence_violations(plan, walls):
    found = []
    for placed in of_role(plan, "fence"):
        if placed.pen is not None:
            found += pen_violations(plan, placed)
            continue
        if not (reach_of(placed, 1) & walls).any() and not (reach_of(placed, 2) & plan.track).any():
            found.append(Violation(9, (placed.x, placed.y), "fence run leans on no ledge, wall, shore or path"))
    return found


def bridge_violations(plan):
    found = []
    carriers = [p for p in plan.placed if p.group == "bridge"]
    for placed in carriers:
        wet = int((placed.art & plan.water).sum())
        need = min(DECK_WATER, int(placed.deck.sum()))
        if wet < need:
            found.append(Violation(9, (placed.x, placed.y), f"{placed.pid} spans {wet} water tiles, want {need}"))
    for placed in of_role(plan, "dressing"):
        near = reach_of(placed, DRESS_REACH)
        if not (near & plan.water).any() and not any((near & other.art).any() for other in carriers):
            found.append(Violation(9, (placed.x, placed.y), f"{placed.pid} stands away from water and every bridge"))
    return found


def farm_violations(plan, walls):
    found = []
    pens = [p for p in of_role(plan, "fence") if p.pen is not None]
    fences = [p for p in of_role(plan, "fence")]
    for placed in of_role(plan, "orchard") + of_role(plan, "crop"):
        near = reach_of(placed, FARM_REACH)
        held = any((near & p.art).any() for p in fences) or any((placed.art & p.pen.inside).any() for p in pens)
        if not held and not (near & walls).any():
            found.append(Violation(9, (placed.x, placed.y), f"{placed.pid} stands with no fence, pen or wall to belong to"))
    return found


def lip_violations(plan):
    found = []
    for placed in plan.placed:
        if not placed.pid.startswith("ledge-lip"):
            continue
        below = np.zeros(plan.shape, dtype=bool)
        below[1:] = placed.foot[:-1]
        if int((below & plan.mass & ~plan.cap).sum()) < LIP_EDGE:
            found.append(Violation(9, (placed.x, placed.y), f"{placed.pid} does not sit on a cliff edge: fewer than {LIP_EDGE} of its tiles have cliff face below"))
    return found


def sign_violations(plan):
    found = []
    places = plan.track | plan.camp_rect
    for portal in of_role(plan, "portal"):
        places |= portal.art
    for sign in of_role(plan, "sign"):
        if not (reach_of(sign, 4) & places).any():
            found.append(Violation(9, (sign.x, sign.y), "signpost stands away from any path, camp or exit"))
    return found


def drift_violations(plan):
    flowers = [p for p in plan.placed if p.group == "flower"]
    if not flowers:
        return []
    low, high = MEADOW_DRIFT if plan.data["meadow"] else DRIFT
    found = []
    mask = np.zeros(plan.shape, dtype=bool)
    for p in flowers:
        mask |= p.art
    for piece in measure.pieces(dilate(dilate(mask)) & dilate(dilate(mask))):
        count = sum(1 for p in flowers if (p.art & piece).any())
        spot = first(piece)
        if not low <= count <= high:
            found.append(Violation(9, spot, f"flower drift of {count}, want {low}-{high}"))
        near = dilate(dilate(piece)) & (plan.blocked | plan.wet | plan.track | plan.camp_rect)
        if not near.any() and not (plan.data["meadow"] and count >= MASS_FREE):
            found.append(Violation(9, spot, "flower drift against no wall or path"))
    return found


def camp_rules(plan):
    found = []
    x, y, w, h = plan.camp["rect"]
    if x < 3 or y < 3 or x + w > plan.cols - 3 or y + h > plan.rows - 3:
        found.append(Violation(10, (x, y), "camp rect leaves less than 3 tiles to the map edge"))
    hard = plan.camp_rect & (plan.mass | plan.wet | plan.forest)
    if hard.any():
        found.append(Violation(10, first(hard), "camp rect overlaps cliff, water or forest"))
    raw = ~plan.blocked
    raw[:3] = raw[-3:] = False
    raw[:, :3] = raw[:, -3:] = False
    seen = measure.reach(raw, tuple(plan.camp["exit"]))
    for sx, sy in plan.camp["slots"] + plan.camp["trainers"] + [plan.camp["exit"]]:
        if not seen[sy, sx]:
            found.append(Violation(10, (sx, sy), "camp slot, trainer or exit is blocked or cut off"))
    found += tent_violations(plan)
    found += clearing_violations(plan)
    found += nook_violations(plan)
    if not plan.data["landmark"] and not any(of_role(plan, role) for role in LANDMARK_ROLES):
        found.append(Violation(10, (0, 0), "map has no landmark"))
    return found


def tent_violations(plan):
    if plan.tent is None or plan.pad is None:
        return [Violation(10, tuple(plan.camp["rect"][:2]), "no free tent footprint beside the camp")]
    return []


def clearing_violations(plan):
    found = []
    x, y, w, h = plan.camp["rect"]
    area = plan.clearing
    kinds = {ch for ch in PLAIN_KINDS if (plan.cells[ch] & area).any()}
    stray = area & ~sum((plan.cells[ch] for ch in PLAIN_KINDS), np.zeros(plan.shape, dtype=bool))
    if stray.any() or len(kinds) > 1 or (plan.top_ground["."] != ~np.zeros(plan.shape, dtype=bool)).any() and (area & plan.mass).any():
        found.append(Violation(10, first(stray) if stray.any() else (x, y), "camp clearing is not one plain ground kind"))
    if (area & (plan.art | plan.tall | plan.mass | plan.wet)).any():
        found.append(Violation(10, first(area & (plan.art | plan.tall | plan.mass | plan.wet)), "camp clearing carries props or terrain"))
    if (area & ~plan.walk).any():
        found.append(Violation(10, first(area & ~plan.walk), "camp clearing is not walkable"))
    bands = (
        plan.walk[max(y - CLEAR_BAND, 0) : y, x : x + w],
        plan.walk[y + h : y + h + CLEAR_BAND, x : x + w],
        plan.walk[y : y + h, max(x - CLEAR_BAND, 0) : x],
        plan.walk[y : y + h, x + w : x + w + CLEAR_BAND],
    )
    free = sum(1 for band in bands if band.size and band.all())
    if free < CLEAR_SIDES:
        found.append(Violation(10, (x, y), f"only {free} sides of the camp keep {CLEAR_BAND} free tiles, want {CLEAR_SIDES}"))
    return found


def nook_violations(plan):
    x, y, w, h = plan.camp["rect"]
    backing = plan.mass | plan.forest
    near, far = CLEAR_BAND, CLEAR_BAND + NOOK_STRIP
    strips = (
        backing[max(y - far, 0) : max(y - near, 0), x : x + w],
        backing[y + h + near : y + h + far, x : x + w],
        backing[y : y + h, max(x - far, 0) : max(x - near, 0)],
        backing[y : y + h, x + w + near : x + w + far],
    )
    backed = sum(1 for strip in strips if strip.size and strip.mean() >= NOOK_SHARE)
    if backed < NOOK_SIDES:
        return [Violation(10, (x, y), f"camp is backed by cliff or forest on {backed} sides, want {NOOK_SIDES}")]
    return []


def patch_rules(plan):
    kinds = np.zeros(plan.shape, dtype=bool)
    for char in PATCH_KINDS:
        kinds |= plan.cells[char]
    share = float((kinds & plan.walk).sum() / plan.walk.sum())
    found = []
    if not PATCH_SHARE[0] <= share <= PATCH_SHARE[1]:
        found.append(Violation(5, (0, 0), f"floor patches are {share:.1%} of the walkable ground, want {PATCH_SHARE[0]:.0%}-{PATCH_SHARE[1]:.0%}"))
    count = len(measure.pieces(kinds))
    if count < PATCH_COUNT:
        found.append(Violation(5, (0, 0), f"{count} floor patches, want at least {PATCH_COUNT}"))
    return found


OUTDOOR = (silhouette, cliff_rules, forest_rules, tall_rules, ground_rules, path_rules, water_rules, prop_rules, camp_rules)
PROFILES = {
    "outdoor": ({}, OUTDOOR),
    "cave": (
        {"WALK_SHARE": (0.2, 0.5), "NARROW_WIDTH": 2, "NARROW_SHARE": 0.15, "WATER_CLUSTER": (1, 4), "CLUSTER_MIX": False},
        (silhouette, wall_rules, patch_rules, ground_rules, path_rules, water_rules, prop_rules, camp_rules),
    ),
}
RULES = OUTDOOR


@contextmanager
def limits(overrides):
    saved = {name: globals()[name] for name in overrides}
    globals().update(overrides)
    try:
        yield
    finally:
        globals().update(saved)


def walk_share(biome):
    return {**PROFILES[biome.rules][0], **biome.limits}.get("WALK_SHARE", WALK_SHARE)


def verify(plan):
    overrides, rules = PROFILES[plan.biome.rules]
    found = []
    with limits({**overrides, **plan.biome.limits}):
        for rule in rules:
            found += rule(plan)
    return found


def difference(a, b):
    return float((a.walk != b.walk).mean())


def distinct(plans):
    found = []
    for i, a in enumerate(plans):
        for b in plans[i + 1 :]:
            if a.biome.group != b.biome.group:
                continue
            share = difference(a, b)
            if share < PAIR_DIFFERENCE:
                found.append(Violation(10, (0, 0), f"maps {a.index + 1} and {b.index + 1} differ on {share:.0%} of their tiles, minimum {PAIR_DIFFERENCE:.0%}"))
            apart = max(abs(a.camp["rect"][0] - b.camp["rect"][0]), abs(a.camp["rect"][1] - b.camp["rect"][1]))
            if apart < CAMP_APART:
                found.append(Violation(10, (0, 0), f"maps {a.index + 1} and {b.index + 1} put the camp {apart} tiles apart, minimum {CAMP_APART}"))
    outdoor = [plan for plan in plans if plan.biome.outdoor]
    free = sum(1 for plan in outdoor if not plan.track.any())
    if outdoor and free < PATH_FREE_SHARE * len(outdoor):
        found.append(Violation(7, (0, 0), f"{free} of {len(outdoor)} outdoor maps have no path, want at least {PATH_FREE_SHARE:.0%}"))
    return found


class RuleError(Exception):
    def __init__(self, found):
        self.found = found
        super().__init__("; ".join(describe(v) for v in found))


def describe(violation):
    return f"rule {violation.rule} at {violation.tile}: {violation.message}"
