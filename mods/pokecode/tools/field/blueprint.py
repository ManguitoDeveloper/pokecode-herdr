import json
import random
from collections import namedtuple
from pathlib import Path

import numpy as np
from PIL import Image

import biomes
import campsite
import cliffs
import lattice
import mask
import props
import setpieces
import tentspot
import terrain
import terrains
import water
from catalog import sheet as ets
from cells import dilate, erode
from stamp import Scene

FOLDER = Path(__file__).resolve().parent / "blueprints"
COLS, ROWS = 80, 48
GRASS, PALE, DUSK_CHAR, TALL_CHAR = ".", ",", ";", "T"
SAND, DIRT, TRACK, BEACH = "s", "d", "p", "b"
SHALLOW, DEEP, BRIDGE, FOREST, FOREST_ODD, STAIRS = "w", "W", "|", "F", "f", ">"
ICE, POND, LAVA = "i", "z", "l"
HBRIDGE, RIVER, RIVER_DEEP = "=", "r", "R"
LEVEL_CHARS = {"1": 1, "2": 2, "3": 3, "A": 1, "B": 2, "C": 3}
TOP_CHARS = "ABC"
GROUND_CHARS = (GRASS, PALE, DUSK_CHAR, TALL_CHAR, SAND, DIRT, TRACK, BEACH)
TOP_LEGEND = GRASS + PALE + DUSK_CHAR + TALL_CHAR + SAND + DIRT + FOREST
PLAIN_CHARS = GRASS + PALE + DUSK_CHAR + SAND + DIRT
LEGEND = "".join(GROUND_CHARS) + SHALLOW + DEEP + BRIDGE + FOREST + FOREST_ODD + STAIRS + "".join(LEVEL_CHARS) + ICE + POND + LAVA + HBRIDGE + RIVER + RIVER_DEEP
CORE = GRASS + TALL_CHAR + TRACK + SHALLOW + DEEP + BRIDGE + STAIRS + HBRIDGE + RIVER + RIVER_DEEP + "".join(LEVEL_CHARS)
KINDS = {PALE: "straw", DUSK_CHAR: "moss", SAND: "sand", DIRT: "dirt", BEACH: "beach"}
STAIR_WIDTH = 2
STAIR_ROWS = cliffs.FACE_ROWS
TUFT_SHARE = 0.35
TUFT_TRIES = 14
DRIFT_OFFSETS = ((0, 0), (3, 1))
SOURCE = "tilesetnorte"
DEFAULTS = {
    "water": "playa",
    "track": "dirt",
    "tall": "tall",
    "tufts": 70,
    "tiers": 1,
    "props": [],
    "setpieces": [],
    "fences": [],
    "runs": [],
    "palisades": [],
    "pens": [],
    "flowers": [],
    "masses": [],
    "meadow": False,
    "afloat": [],
    "landmark": {},
}
CAMP_KEYS = ("ground", "props", "blooms")
CLEARING_PAD = (8, 6)
WATERBORNE = ("bridge", "boat", "dressing")
DECK_COVER = 0.5
PEN_MIN = 5
MASS_MIN = 4
MASS_FILL = 0.7
MASS_RAGGED = 0.5

Placed = namedtuple("Placed", "pid x y art foot group deck pen", defaults=(None, None))
Pen = namedtuple("Pen", "inside gate")


class Blueprint:
    def __init__(self, grid, data, tops=None):
        self.grid = grid
        self.tops = tops
        self.problems = biomes.problems(data.get("biome", biomes.DEFAULT), data.get("variant"))
        self.biome = None if self.problems else biomes.get(data.get("biome", biomes.DEFAULT), data.get("variant"))
        self.data = {**DEFAULTS, **(self.biome.defaults if self.biome else {}), **data}
        self.allowed = self.drawable()

    def drawable(self):
        if self.biome is None:
            return LEGEND
        forest = FOREST + FOREST_ODD if self.data.get("family") else ""
        return CORE + "".join(self.biome.kinds) + forest

    @property
    def rows(self):
        return len(self.grid)

    @property
    def cols(self):
        return len(self.grid[0])

    def cells(self, chars):
        return np.array([[ch in chars for ch in line] for line in self.grid], dtype=bool)

    def top_cells(self, chars):
        if self.tops is None:
            return np.zeros((self.rows, self.cols), dtype=bool)
        return np.array([[ch in chars for ch in line] for line in self.tops], dtype=bool)


def read(number, folder=FOLDER):
    lines = (Path(folder) / f"map-{number}.txt").read_text().splitlines()
    data = json.loads((Path(folder) / f"map-{number}.json").read_text())
    tops = Path(folder) / f"map-{number}.top.txt"
    return Blueprint(lines, data, tops.read_text().splitlines() if tops.is_file() else None)


def available(folder=FOLDER):
    return sorted(int(p.stem[4:]) for p in Path(folder).glob("map-*.txt") if p.stem[4:].isdigit())


def shape_errors(blueprint, cols=COLS, rows=ROWS):
    errors = []
    if blueprint.rows != rows or any(len(line) != cols for line in blueprint.grid):
        errors.append(f"grid is not {cols}x{rows}")
    errors += blueprint.problems
    errors += [f"unknown cliff kit {name!r}" for name in blueprint.data.get("cliffs", []) if name != "norte" and name not in cliffs.load_catalog()["kits"]]
    for y, line in enumerate(blueprint.grid):
        for x, ch in enumerate(line):
            if ch not in LEGEND:
                errors.append(f"unknown character {ch!r} at {(x, y)}")
            elif ch not in blueprint.allowed:
                errors.append(f"character {ch!r} at {(x, y)} is not drawn in biome {blueprint.biome.name} ({blueprint.biome.variant})")
    if blueprint.tops is not None:
        if len(blueprint.tops) != rows or any(len(line) != cols for line in blueprint.tops):
            errors.append(f"tops grid is not {cols}x{rows}")
        for y, line in enumerate(blueprint.tops):
            errors += [f"unknown top character {ch!r} at {(x, y)}" for x, ch in enumerate(line) if ch not in TOP_LEGEND]
            errors += [f"top character {ch!r} at {(x, y)} is not drawn in this biome" for x, ch in enumerate(line) if ch in TOP_LEGEND and ch not in blueprint.allowed]
    errors += pen_errors(blueprint, cols, rows)
    errors += mass_errors(blueprint, cols, rows)
    baked = [key for key in CAMP_KEYS if key in blueprint.data["camp"]]
    if baked:
        errors.append(f"camp bakes {baked}: the camp is drawn at runtime over plain ground")
    return errors


def pen_errors(blueprint, cols, rows):
    errors = []
    for spec in blueprint.data["pens"]:
        x, y, w, h = spec["rect"]
        gate = spec["gate"]
        side, at, width = gate["side"], gate["at"], gate.get("width", props.GATE_WIDTH[0])
        length = w if side in "ns" else h
        if side not in props.SIDES:
            errors.append(f"pen at {(x, y)}: gate side {side!r} is not one of n, s, e, w")
        elif not (props.GATE_WIDTH[0] <= width <= props.GATE_WIDTH[1] and 2 <= at and at + width <= length - 2):
            errors.append(f"pen at {(x, y)}: a gate of width {width} at {at} does not fit a side of {length} (width {props.GATE_WIDTH[0]}-{props.GATE_WIDTH[1]}, keeps 2 tiles from each corner)")
        if min(w, h) < PEN_MIN or x < 0 or y < 0 or x + w > cols or y + h > rows:
            errors.append(f"pen at {(x, y)}: {w}x{h} is smaller than {PEN_MIN} or outside the map")
    errors += [f"rail run at {(x, y)}: {n} wide, minimum {props.RAIL_MIN}" for x, y, n in blueprint.data["runs"] if n < props.RAIL_MIN]
    errors += [f"palisade at {(x, y)}: axis {axis!r} is not h or v" for x, y, _, axis in blueprint.data["palisades"] if axis not in ("h", "v")]
    return errors


def mass_errors(blueprint, cols, rows):
    if blueprint.data["masses"] and not blueprint.data["meadow"]:
        return ["masses need \"meadow\": true: drifts stay capped at 15 flowers"]
    errors = []
    for x, y, w, h, family in blueprint.data["masses"]:
        if family not in props.BLOOMS:
            errors.append(f"mass at {(x, y)}: unknown flower family {family!r}")
        if w < MASS_MIN or h < MASS_MIN or x < 0 or y < 0 or x + w > cols or y + h > rows:
            errors.append(f"mass at {(x, y)}: {w}x{h} is smaller than {MASS_MIN} or outside the map")
    return errors


class Plan:
    def __init__(self, kit, blueprint, index, cols=COLS, rows=ROWS):
        errors = shape_errors(blueprint, cols, rows)
        if errors:
            raise ValueError("; ".join(errors[:6]) + (f"; and {len(errors) - 6} more" if len(errors) > 6 else ""))
        self.kit = kit
        self.blueprint = blueprint
        self.biome = blueprint.biome
        self.data = blueprint.data
        biomes.register(kit)
        self.slot_rows = kit.library.shape(self.data["family"])[0] if self.data.get("family") else lattice.SLOT
        self.index = index
        self.cols, self.rows = cols, rows
        self.shape = (rows, cols)
        seed = self.data["seed"]
        self.rng = random.Random(seed)
        self.grass_rng = random.Random(f"grass-{seed}")
        self.scene = Scene(kit, cols, rows)
        self.placed = []
        self.skipped = []
        self.art = np.zeros(self.shape, dtype=bool)
        self.camp = campsite.geometry((*self.data["camp"]["at"], *campsite.RECT_SIZE))
        self.tent = None
        self.read_classes()

    def read_classes(self):
        bp = self.blueprint
        self.cells = {ch: bp.cells(ch) for ch in LEGEND}
        self.levels = np.zeros(self.shape, dtype=int)
        for ch, level in LEVEL_CHARS.items():
            self.levels[self.cells[ch]] = level
        self.stairs = self.cells[STAIRS]
        for y, x in np.argwhere(self.stairs):
            self.levels[y, x] = self.levels[y - 1, x] if y else 0
        self.mass = self.levels > 0
        self.tops = self.walkable_tops()
        self.cap = self.cap_cells()
        self.bridge = self.cells[BRIDGE]
        self.hbridge = self.cells[HBRIDGE]
        self.river = self.cells[RIVER] | self.cells[RIVER_DEEP]
        self.deep = self.cells[DEEP] | self.cells[RIVER_DEEP]
        self.water = self.cells[SHALLOW] | self.cells[DEEP] | self.bridge | self.hbridge | self.river
        self.lava = self.cells[LAVA]
        self.pond = self.cells[POND]
        self.wet = self.water | self.lava | self.pond
        self.forest_even = self.cells[FOREST]
        self.forest_odd = self.cells[FOREST_ODD]
        self.forest = self.forest_even | self.forest_odd
        self.tall = self.cells[TALL_CHAR] | self.blueprint.top_cells(TALL_CHAR)
        self.top_forest = self.blueprint.top_cells(FOREST)
        self.top_ground = {ch: self.blueprint.top_cells(ch) for ch in TOP_LEGEND if ch not in (TALL_CHAR, FOREST)}
        self.beach = self.cells[BEACH]
        self.track = self.cells[TRACK]
        x, y, w, h = self.camp["rect"]
        self.camp_rect = np.zeros(self.shape, dtype=bool)
        self.camp_rect[y : y + h, x : x + w] = True

    def walkable_tops(self):
        out = np.zeros(self.shape, dtype=bool)
        for level in range(1, int(self.levels.max()) + 1):
            flat = self.levels >= level
            here = np.zeros(self.shape, dtype=bool)
            for ch, value in LEVEL_CHARS.items():
                if ch in TOP_CHARS and value == level:
                    here |= self.cells[ch]
            sides = (cliffs.column_of(flat, 0) == cliffs.MIDDLE) & (cliffs.column_of(flat, 1) == cliffs.MIDDLE)
            out |= here & (cliffs.categories(flat) == cliffs.FILL) & sides
        return out

    def ground_tile(self, x, y):
        if self.ground:
            self.scene.put(self.grass_rng.choices(self.ground, self.ground_weights)[0], x, y)
        elif self.grass_rng.random() < terrain.PLAIN_SHARE:
            self.scene.put(terrain.GRASS_PLAIN, x, y)
        else:
            self.scene.put(terrain.GRASS, x, y, 0, (self.grass_rng.randrange(2), self.grass_rng.randrange(2)))

    def lay_grass(self):
        self.ground, self.ground_weights = [], []
        if self.biome.ground != "grass":
            tiles = biomes.assets()["tiles"]
            for name, weight in self.biome.ground:
                spec = tiles[name]
                image = terrains.fill_art(self.kit.library, spec)[0][0]
                self.ground.append(self.kit.tile(("ground", name), image, "ground"))
                self.ground_weights.append(weight)
        for y in range(self.rows):
            for x in range(self.cols):
                self.ground_tile(x, y)

    def kind_layer(self, char, cells):
        return terrains.painter(self.kit.library, self.biome.kinds[char], cells)

    def lay_water(self):
        if self.beach.any():
            self.scene.put_layer(self.kind_layer(BEACH, self.beach))
        if not self.water.any():
            return
        water.put(self.scene, self.water, self.data["water"], deep=self.deep)
        for x, y0, y1 in self.bridges():
            terrain.bridge(self.scene, x, y0, y1)
        for x0, x1, y in self.hbridges():
            terrain.hbridge(self.scene, x0, x1, y)

    def bridges(self):
        found = []
        cells = self.bridge
        seen = np.zeros(self.shape, dtype=bool)
        for y, x in np.argwhere(cells):
            if seen[y, x]:
                continue
            y1 = y
            while y1 + 1 < self.rows and cells[y1 + 1, x]:
                y1 += 1
            seen[y : y1 + 1, x : x + terrain.BRIDGE_W] = True
            found.append((int(x), int(y), int(y1)))
        return found

    def hbridges(self):
        found = []
        cells = self.hbridge
        seen = np.zeros(self.shape, dtype=bool)
        for y, x in np.argwhere(cells):
            if seen[y, x]:
                continue
            x1 = x
            while x1 + 1 < self.cols and cells[y, x1 + 1]:
                x1 += 1
            seen[y : y + terrain.BRIDGE_W, x : x1 + 1] = True
            found.append((int(x), int(x1), int(y)))
        return found

    def lay_ground(self):
        for char in self.biome.kinds:
            cells = self.cells[char]
            if char != BEACH and cells.any():
                self.scene.put_layer(self.kind_layer(char, cells))
        self.scene.extra |= self.lava | self.pond
        if self.track.any():
            self.scene.put_layer(water.Painter(self.track, self.data["track"]))

    def lay_tops(self):
        for char in self.biome.kinds:
            cells = self.top_ground.get(char)
            if cells is not None and cells.any():
                self.scene.put_layer(self.kind_layer(char, cells))

    def lay_cliffs(self):
        if not self.mass.any():
            return
        names = self.data.get("cliffs") or self.biome.cliffs
        kits = [cliffs.load_kit(self.kit.library, name, self.mouth_art()) for name in names]
        cliffs.place(self.scene, kits, self.levels, self.mouths)
        self.lay_void()
        walkable = self.tops | self.stairs
        self.scene.extra |= self.mass & ~walkable
        self.scene.open |= walkable
        for x, y, width in self.stair_spans():
            terrain.stairs(self.scene, x, y, width, STAIR_ROWS)

    @property
    def mouths(self):
        landmark = self.data["landmark"]
        return [tuple(spot) for spot in ([landmark["cave"]] if "cave" in landmark else []) + landmark.get("mouths", [])]

    def mouth_art(self):
        if not self.biome.mouth:
            return None
        piece = self.kit.pieces[self.biome.mouth]
        col, row, w, h = piece["rect"]
        source = self.kit.library.source(piece["sheet"])
        return [[terrains.crop(source, col + i, row + j) for i in range(w)] for j in range(h)]

    def lay_void(self):
        if not self.biome.void:
            return
        inner = self.mass
        for _ in range(self.biome.void):
            inner = erode(inner)
        tile = self.kit.tile(("void",), Image.new("RGBA", (ets.TILE, ets.TILE), (0, 0, 0, 255)), "decor")
        for y, x in np.argwhere(inner):
            self.scene.put(tile, int(x), int(y))

    def stair_spans(self):
        spans = []
        seen = np.zeros(self.shape, dtype=bool)
        for y, x in np.argwhere(self.stairs):
            if not seen[y, x]:
                width = 1
                while x + width < self.cols and self.stairs[y, x + width]:
                    width += 1
                seen[y : y + STAIR_ROWS, x : x + width] = True
                spans.append((int(x), int(y), width))
        return spans

    def room(self):
        taken = self.mass | self.wet | self.art | dilate(self.camp_rect)
        return ~taken

    def lay_forest(self):
        self.stamped = np.zeros(self.shape, dtype=bool)
        self.gaps = np.zeros(self.shape, dtype=bool)
        self.lifts = np.zeros(self.shape, dtype=bool)
        self.crowns = np.zeros(self.shape, dtype=bool)
        self.cores = np.zeros(self.shape, dtype=bool)
        self.planted = []
        if not self.data.get("family"):
            return
        members = self.kit.library.family(self.data["family"])
        shape = self.kit.library.shape(self.data["family"])
        jobs = ((0, self.forest_even, self.room()), (1, self.forest_odd, self.room()), (0, self.top_forest, self.cap & ~self.art))
        for phase, cells, room in jobs:
            if cells.any():
                held, planted = lattice.plant(self.kit, self.scene, cells, phase, self.data["seed"], members, room, shape)
                self.stamped |= held
                slots = lattice.covered(lattice.slot_grid(cells, phase, shape[0]), phase, self.shape, shape[0])
                self.gaps |= slots & ~held
                self.lifts |= held & ~slots
                self.crowns |= lattice.crown_cells(lattice.slot_grid(cells, phase, shape[0]), phase, members, room, self.shape, shape[0])
                self.cores |= held & slots
                self.planted += planted

    def lay_tall(self):
        if self.tall.any():
            cells = self.tall & ~self.scene.blocked()
            self.scene.put_layer(water.Painter(cells, self.data["tall"]))

    def footprint(self, parts, x, y):
        foot = np.zeros(self.shape, dtype=bool)
        art = np.zeros(self.shape, dtype=bool)
        for part, dx, dy in parts:
            w, h = self.kit.span(part)
            terrain.mark(art, x + dx, y + dy, w, h)
            flags = self.kit.blocked(part)
            r0, c0 = y + dy, x + dx
            r1, c1 = min(r0 + h, self.rows), min(c0 + w, self.cols)
            if r0 >= 0 and c0 >= 0 and r1 > r0 and c1 > c0:
                foot[r0:r1, c0:c1] |= flags[: r1 - r0, : c1 - c0]
        return foot, art

    def placeable(self, parts, x, y, foot, art, spots, group=None):
        w, h = self.span_of(parts)
        if x < 0 or y < 0 or x + w > self.cols or y + h > self.rows or (art & self.art).any():
            return False
        wet = np.zeros(self.shape, dtype=bool) if group in WATERBORNE else self.wet
        if (foot & (wet | self.forest | spots | self.camp_rect)).any() or (art & self.camp_rect).any():
            return False
        if group == "boat" and (art & ~self.water).any():
            return False
        on_mass = foot & self.mass
        if on_mass.any() and ((art & self.mass & ~self.cap).any() or not (on_mass <= self.cap).all()):
            return False
        return True

    def cap_cells(self):
        flat = np.zeros(self.shape, dtype=bool)
        for level in range(1, int(self.levels.max()) + 1):
            mass = self.levels >= level
            sides = (cliffs.column_of(mass, 0) == cliffs.MIDDLE) & (cliffs.column_of(mass, 1) == cliffs.MIDDLE)
            flat |= (cliffs.categories(mass) == cliffs.FILL) & sides & (self.levels == level)
        return flat

    def span_of(self, parts):
        spans = [(dx + self.kit.span(part)[0], dy + self.kit.span(part)[1]) for part, dx, dy in parts]
        return max(w for w, _ in spans), max(h for _, h in spans)

    def spots(self):
        out = np.zeros(self.shape, dtype=bool)
        for x, y in self.camp["slots"] + self.camp["trainers"] + [self.camp["exit"]]:
            out[y, x] = True
        return out

    def group_of(self, pid):
        kind = self.kit.pieces[props.parts(pid)[0][0]]["kind"]
        return kind if kind in setpieces.ROLES else "prop"

    def deck_cells(self, pid, x, y, foot):
        w, h = self.kit.span(pid)
        alpha = np.asarray(self.kit.art(pid).getchannel("A")) > 0
        deck = np.zeros(self.shape, dtype=bool)
        for j in range(h):
            for i in range(w):
                tile = alpha[j * ets.TILE : (j + 1) * ets.TILE, i * ets.TILE : (i + 1) * ets.TILE]
                if tile.mean() >= DECK_COVER and 0 <= y + j < self.rows and 0 <= x + i < self.cols:
                    deck[y + j, x + i] = True
        return deck & ~foot

    def seal_cells(self, parts, x, y, foot):
        sealed = np.zeros(self.shape, dtype=bool)
        for part, dx, dy in parts:
            for i, j in self.kit.pieces[part]["tops"] if self.kit.pieces[part].get("seal") else []:
                if 0 <= y + dy + j < self.rows and 0 <= x + dx + i < self.cols:
                    sealed[y + dy + j, x + dx + i] = True
        return sealed & ~foot

    def put(self, pid, x, y, group=None, parts=None, pen=None):
        parts = parts or props.parts(pid)
        group = group or self.group_of(pid)
        foot, art = self.footprint(parts, x, y)
        if not self.placeable(parts, x, y, foot, art, self.spots(), group):
            self.skipped.append((pid, x, y))
            return False
        for part, dx, dy in parts:
            self.scene.put(part, x + dx, y + dy)
        self.art |= art
        deck = None
        if group == "bridge":
            deck = self.deck_cells(pid, x, y, foot)
            self.scene.open |= deck
        self.scene.solid |= self.seal_cells(parts, x, y, foot)
        self.placed.append(Placed(pid, x, y, art, foot, group, deck, pen))
        return True

    def lay_props(self):
        for pid, x, y in self.data["props"] + self.data["setpieces"]:
            self.put(pid, x, y)
        for x, y, runs in self.data["fences"]:
            self.put(f"fence-{runs}", x, y, "fence", props.fence(runs))
        for x, y, width in self.data["runs"]:
            self.put(f"rail-{width}", x, y, "fence", props.rail(width))
        for x, y, length, axis in self.data["palisades"]:
            self.put(f"palisade-{axis}{length}", x, y, "fence", props.palisade(length, axis))
        for spec in self.data["pens"]:
            self.put_pen(spec)
        for cluster in self.data["afloat"]:
            for pid, x, y in cluster:
                self.afloat(pid, x, y)

    def put_pen(self, spec):
        x, y, w, h = spec["rect"]
        gate = spec["gate"]
        side, at, width = gate["side"], gate["at"], gate.get("width", props.GATE_WIDTH[0])
        gap, _ = props.gate_cells(w, h, side, at, width)
        inside, opening = np.zeros(self.shape, dtype=bool), np.zeros(self.shape, dtype=bool)
        terrain.mark(inside, x + 1, y + 1, w - 2, h - 2)
        for i, j in gap:
            opening[y + j, x + i] = True
        self.put(f"pen-{w}x{h}", x, y, "fence", props.pen(w, h, side, at, width), Pen(inside, opening))

    def afloat(self, pid, x, y):
        w, h = self.kit.span(pid)
        if not self.water[y : y + h, x : x + w].all() or self.art[y : y + h, x : x + w].any():
            self.skipped.append((pid, x, y))
            return
        self.scene.put(pid, x, y)
        terrain.mark(self.art, x, y, w, h)
        self.placed.append(Placed(pid, x, y, np.zeros(self.shape, dtype=bool), np.zeros(self.shape, dtype=bool), "afloat"))

    def lay_flowers(self):
        for x, y, family in self.data["flowers"]:
            flip = self.rng.random() < 0.5
            for ox, oy in DRIFT_OFFSETS:
                for dx, dy in self.rng.choice(props.CLUSTERS):
                    self.flower(x + ox + (2 - dx if flip else dx), y + oy + dy, family)

    def lay_masses(self):
        for x, y, w, h, family in self.data["masses"]:
            cx, cy = x + (w - 1) / 2, y + (h - 1) / 2
            for row in range(y, y + h):
                for col in range(x, x + w):
                    reach = ((col - cx) / (w / 2)) ** 2 + ((row - cy) / (h / 2)) ** 2
                    if reach < 1 + MASS_RAGGED * (self.rng.random() - 0.5) and self.rng.random() < MASS_FILL:
                        self.flower(col, row, family)

    def flower(self, col, row, family):
        pid = self.kit.choose(self.rng, list(props.BLOOMS[family]))
        w, h = self.kit.span(pid)
        art = np.zeros(self.shape, dtype=bool)
        terrain.mark(art, col, row, w, h)
        bare = self.cells[GRASS] | self.cells[PALE] | self.cells[DUSK_CHAR]
        if col < 0 or row < 0 or col + w > self.cols or row + h > self.rows or (art & ~bare).any():
            return
        if (art & (self.art | self.scene.blocked() | self.clearing)).any():
            return
        self.scene.put(pid, col, row)
        self.art |= art
        self.placed.append(Placed(pid, col, row, art, np.zeros(self.shape, dtype=bool), "flower"))

    def lay_tufts(self):
        tufts = list(props.TUFTS) if self.biome.tufts is None else self.biome.tufts
        if not tufts:
            return
        open_ground = self.cells[GRASS] | self.cells[PALE] | self.cells[DUSK_CHAR]
        walls = dilate(self.scene.blocked() | self.wet)
        placed = 0
        for _ in range(self.data["tufts"] * TUFT_TRIES):
            if placed == self.data["tufts"]:
                break
            c, r = self.rng.randrange(0, self.cols), self.rng.randrange(0, self.rows)
            if not open_ground[r, c] or self.art[r, c] or self.clearing[r, c]:
                continue
            if walls[r, c] or self.rng.random() < TUFT_SHARE:
                pid = self.kit.choose(self.rng, tufts)
                self.scene.put(pid, c, r)
                self.art[r, c] = True
                placed += 1

    def derive(self):
        self.blocked = self.scene.blocked()
        core = (self.blocked & ~(self.lifts & ~self.cores)) | self.gaps
        shut, _ = mask.derive(core.copy(), self.camp)
        opened, _ = mask.derive(self.blocked.copy(), self.camp)
        free = ~(core | self.crowns)
        free[: mask.BORDER] = free[-mask.BORDER :] = False
        free[:, : mask.BORDER] = free[:, -mask.BORDER :] = False
        free |= self.camp_rect
        self.pocket_cells = free & ~shut
        self.pockets = int(self.pocket_cells.sum())
        self.walk = opened & (shut | self.gaps)

    def seat_tent(self):
        self.tent = tentspot.find(self.camp, self.walk & ~self.art, self.index)
        self.pad = None
        self.clearing = self.camp_rect.copy()
        if self.tent is None:
            return
        col, row, cols, rows = self.tent
        self.pad = (col - 1, row + rows - tentspot.GROUND_ROWS)
        px, py = self.pad
        terrain.mark(self.clearing, px - 1, py - 1, CLEARING_PAD[0], CLEARING_PAD[1])

    def build(self):
        self.lay_grass()
        self.lay_water()
        self.lay_ground()
        self.lay_cliffs()
        self.lay_tops()
        self.lay_props()
        self.lay_forest()
        self.lay_tall()
        self.derive()
        self.seat_tent()
        self.lay_flowers()
        self.lay_masses()
        self.lay_tufts()
        self.blocked = self.scene.blocked()
        return self
