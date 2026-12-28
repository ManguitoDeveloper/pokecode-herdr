import argparse
import json
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
from PIL import Image, ImageDraw, ImageSequence

import gridsheet
import kits
import looks

MOD = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
TILE = looks.TILE
MARGIN = 2
WALKS = Path.home() / ".local" / "state" / "pokecode" / "cache" / "trainer-walks" / "trainer"
TRAINERS = ("protagonists_01_kanto_red", "protagonists_01_kanto_leaf", "protagonists_05_unova_hilbert")
INSIDE = (0, 120, 255, 255)
OUTSIDE = (255, 150, 0, 255)
PATH = (255, 40, 120, 255)
WALK_FRAME_MS = 200
KIT_MAPS = {
    "woodcutter": "map-1.png",
    "picnic": "map-2.png",
    "ranger": "iberia-255.png",
    "garden": "b2w2-12.png",
    "beach": "iberia-315.png",
    "plaza": "iberia-30.png",
    "topiary": "iberia-255.png",
    "hideout": "b2w2-12.png",
    "restop": "map-1.png",
    "campfire": "iberia-30.png",
}
MATRIX_MAPS = (("grass", "map-1.png"), ("sand", "iberia-315.png"), ("snow", "iberia-255.png"), ("teal", "b2w2-12.png"))
ROUND_TWO = {"picnic": "iberia-30.png", "campfire": "iberia-30.png", "hideout": "b2w2-12.png"}
ROUND_TWO_ORDER = ("woodcutter", "picnic", "ranger", "garden", "beach", "plaza", "topiary", "hideout", "restop", "campfire")
SHEET_FILL = (24, 24, 32)
LABEL_HEIGHT = 17
NEAR_TILES = 5
CLOSEUP = 3


def read_json(path):
    with open(path) as handle:
        return json.load(handle)


def node(script, *args):
    out = subprocess.run(["node", str(HERE / script), *args], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def class_of(mod, file):
    return read_json(mod / "assets" / "field" / ".camp-grounds.json")["maps"].get(file, "grass")


def creature_ids(mod):
    manifest = read_json(mod / "assets" / "sprites" / "manifest.json")
    config = read_json(mod / "config.json")
    by_key = {entry["key"]: ident for ident, entry in manifest["species"].items()}
    roster = config["teams"]["claude"]
    kinds = {"unknown": roster["unknown"], **roster["kinds"]}
    return manifest, {name: by_key[item["species"]] for name, item in kinds.items()}


def sleeping(mod, manifest, ident):
    entry = manifest["species"][ident]
    image = Image.open(mod / "assets" / "sprites" / ident / "sleep.png").convert("RGBA")
    return image.resize(tuple(entry["size"]), Image.NEAREST), entry["anchor"]


def trainer_art(mod, manifest, ident, row, frame=None):
    entry = manifest["trainer"]["roster"][ident]
    if frame is None:
        image = Image.open(mod / "assets" / "sprites" / "trainer" / ident / f"still-{row}.png").convert("RGBA")
    else:
        sheet = Image.open(WALKS / ident / f"walk-{row}.webp")
        image = [f.convert("RGBA") for f in ImageSequence.Iterator(sheet)][frame % 4]
    return image.resize(tuple(entry["size"]), Image.NEAREST), entry["anchor"]


def field_art(mod, name):
    with Image.open(mod / "assets" / "field" / name) as image:
        return image.convert("RGBA")


def moving_frames(mod, effect):
    with Image.open(mod / "assets" / "field" / effect["file"]) as image:
        return [frame.convert("RGBA") for frame in ImageSequence.Iterator(image)]


def built_kits(mod):
    return kits.entries_of(mod / "assets" / "field")


def loaded_kit(mod, entry, ground_class):
    def dressed(pieces):
        return [dict(piece, image=field_art(mod, piece.get("variants", {}).get(ground_class, piece["file"]))) for piece in pieces]

    return SimpleNamespace(
        name=entry["name"],
        ground=field_art(mod, entry["ground"].replace("{class}", ground_class)),
        bodies=dressed(entry["bodies"]),
        caps=dressed(entry["caps"]),
        fx=[dict(effect, frames=moving_frames(mod, effect)) for effect in entry["fx"]],
    )


def bounds(rect, shelter, points, entry, sheet):
    rx, ry, rw, rh = rect
    xs = [rx * TILE, (rx + rw) * TILE] + [p["x"] - 40 for p in points] + [p["x"] + 40 for p in points]
    ys = [ry * TILE, (ry + rh) * TILE] + [p["y"] - 70 for p in points] + [p["y"] + 20 for p in points]
    if shelter:
        xs += [shelter["col"] * TILE, (shelter["col"] + shelter["cols"]) * TILE]
        ys += [shelter["row"] * TILE, (shelter["row"] + shelter["rows"]) * TILE]
    left = max(int(min(xs) // TILE) - MARGIN, 0)
    top = max(int(min(ys) // TILE) - MARGIN, 0)
    right = min(int(max(xs) // TILE) + 1 + MARGIN, entry.get("cols", sheet["cols"]))
    bottom = min(int(max(ys) // TILE) + 1 + MARGIN, entry.get("rows", sheet["rows"]))
    return left, top, right, bottom


class Scene:
    def __init__(self, mod, look_id, file):
        self.mod = mod
        self.file = file
        self.manifest, self.ids = creature_ids(mod)
        self.sheet = read_json(mod / "assets" / "field" / "maps.json")
        self.entry = next(item for item in self.sheet["maps"] if item["file"] == file)
        self.placed = node("placement.mjs", "show", file, look_id)
        self.rect = self.placed["rect"]
        self.shelter = self.placed["shelter"]
        self.ground = class_of(mod, file)
        self.kit = loaded_kit(mod, built_kits(mod)[look_id], self.ground)
        self.backdrop = Image.open(mod / "assets" / "field" / file).convert("RGBA")
        over = self.entry.get("over")
        self.over = Image.open(mod / "assets" / "field" / over).convert("RGBA") if over else None
        self.box = bounds(self.rect, self.shelter, self.placed["spots"] + self.placed["pois"], self.entry, self.sheet)

    def crop(self, image):
        left, top, right, bottom = self.box
        return image.crop((left * TILE, top * TILE, right * TILE, bottom * TILE)).copy()

    def offset(self):
        return self.box[0] * TILE, self.box[1] * TILE

    def camp_origin(self):
        ox, oy = self.offset()
        return self.rect[0] * TILE - ox, self.rect[1] * TILE - oy

    def layers(self, walkers, frame=0):
        ox, oy = self.offset()
        cx, cy = self.camp_origin()
        found = [(body["base"] + cy, body["image"], cx + body["x"], cy + body["y"]) for body in self.kit.bodies]
        for name, spot in self.placed["seats"]:
            image, anchor = sleeping(self.mod, self.manifest, self.ids[name])
            found.append((spot["y"] - oy, image, spot["x"] - ox - anchor[0], spot["y"] - oy - anchor[1]))
        for ident, point, row, step in walkers:
            image, anchor = trainer_art(self.mod, self.manifest, ident, row, step)
            found.append((point["y"] - oy, image, point["x"] - ox - anchor[0], point["y"] - oy - anchor[1]))
        if self.shelter:
            found.append(((self.shelter["row"] + self.shelter["rows"]) * TILE - oy, field_art(self.mod, self.shelter["file"]), self.shelter["col"] * TILE + self.shelter["x"] - ox, self.shelter["row"] * TILE + self.shelter["y"] - oy))
        for cap in self.kit.caps:
            found.append((cap["base"] + cy, cap["image"], cx + cap["x"], cy + cap["y"]))
        for effect in self.kit.fx:
            image = effect["frames"][frame % len(effect["frames"])]
            found.append((effect["base"] + cy, image, cx + effect["x"], cy + effect["y"]))
        return sorted(found, key=lambda item: item[0])

    def paint(self, walkers, trace=None, frame=0):
        canvas = self.crop(self.backdrop)
        ox, oy = self.offset()
        cx, cy = self.camp_origin()
        canvas.alpha_composite(self.kit.ground, (cx, cy))
        for _, image, x, y in self.layers(walkers, frame):
            canvas.alpha_composite(image, (int(x), int(y)))
        if self.over is not None:
            canvas.alpha_composite(self.crop(self.over))
        if trace:
            trace(canvas, ox, oy)
        return canvas

    def standing(self):
        return [(ident, home, 0, None) for ident, home in zip(TRAINERS, self.placed["trainers"])]


def rings(scene):
    def draw(canvas, ox, oy):
        pen = ImageDraw.Draw(canvas)
        for number, spot in enumerate(scene.placed["spots"]):
            x, y = spot["x"] - ox, spot["y"] - oy
            pen.ellipse((x - 24, y - 40, x + 24, y), outline=INSIDE if number < scene.placed["inside"] else OUTSIDE, width=2)
        for poi in scene.placed["pois"]:
            x, y = poi["x"] - ox, poi["y"] - oy
            pen.ellipse((x - 3, y - 3, x + 3, y + 3), fill=PATH)

    return draw


def labelled(image, text, scale):
    image = image.resize((image.width * scale, image.height * scale), Image.NEAREST)
    pen = ImageDraw.Draw(image)
    pen.rectangle((0, 0, 8 + 6 * len(text), 16), fill=(0, 0, 0, 255))
    pen.text((4, 3), text, fill=(255, 255, 255, 255))
    return image


def sheet_of(images, columns, gap=6, fill=(24, 24, 32, 255)):
    width = max(image.width for image in images)
    height = max(image.height for image in images)
    rows = -(-len(images) // columns)
    canvas = Image.new("RGBA", (columns * (width + gap) + gap, rows * (height + gap) + gap), fill)
    for index, image in enumerate(images):
        canvas.alpha_composite(image, (gap + (index % columns) * (width + gap), gap + (index // columns) * (height + gap)))
    return canvas


def counts(scene):
    inside = scene.placed["inside"]
    return f"{inside} inside, {len(scene.placed['spots']) - inside} outside"


def kits_sheet(mod, out, debug):
    panels = []
    for ident, kit in built_kits(mod).items():
        scene = Scene(mod, ident, KIT_MAPS[ident])
        canvas = scene.paint(scene.standing(), rings(scene) if debug else None)
        panels.append(labelled(canvas, f"{kit['name']} on {scene.file}: {counts(scene)}", 1))
    sheet_of(panels, 2).convert("RGB").save(out)


def px_box(rect):
    return rect[0] * TILE, rect[1] * TILE, (rect[0] + rect[2]) * TILE, (rect[1] + rect[3]) * TILE


def united(first, second):
    return min(first[0], second[0]), min(first[1], second[1]), max(first[2], second[2]), max(first[3], second[3])


def grown(box, margin):
    return box[0] - margin, box[1] - margin, box[2] + margin, box[3] + margin


def clipped(box, window):
    return max(box[0], window[0]), max(box[1], window[1]), min(box[2], window[2]), min(box[3], window[3])


def shelter_view(scene):
    area = px_box([scene.shelter["col"], scene.shelter["row"], scene.shelter["cols"], scene.shelter["rows"]])
    near = clipped(px_box(scene.rect), grown(area, NEAR_TILES * TILE))
    return united(grown(area, TILE), near)


def camp_view(scene):
    box = px_box(scene.rect)
    if scene.shelter:
        box = united(box, px_box([scene.shelter["col"], scene.shelter["row"], scene.shelter["cols"], scene.shelter["rows"]]))
    return grown(box, TILE // 2)


def shot(scene, view, scale, text, rings_on=False):
    ox, oy = scene.offset()
    canvas = scene.paint(scene.standing(), rings(scene) if rings_on else None)
    cut = canvas.crop((int(view[0]) - ox, int(view[1]) - oy, int(view[2]) - ox, int(view[3]) - oy))
    return labelled(cut, text, scale)


def placed_shelters():
    found = {}
    for row in node("placement.mjs", "report"):
        if row["got"] and row["got"] not in found:
            found[row["got"]] = row
    return found


def shelters_sheet(mod, out):
    panels = []
    for name, row in placed_shelters().items():
        scene = Scene(mod, row["kit"], row["file"])
        door = "door" if row["doored"] else "no door stop"
        panels.append(shot(scene, shelter_view(scene), CLOSEUP, f"{name} on {row['file']} ({row['ground']}), {row['kit']}, {row['side']}, {door}"))
    sheet_of(panels, 3).convert("RGB").save(out)


def matrix_sheet(mod, out):
    panels = []
    for ident in built_kits(mod):
        for ground_class, file in MATRIX_MAPS:
            scene = Scene(mod, ident, file)
            name = scene.shelter["id"] if scene.shelter else "no shelter"
            panels.append(shot(scene, camp_view(scene), 1, f"{ident} on {ground_class} ({file}): {name}"))
    sheet_of(panels, len(MATRIX_MAPS)).convert("RGB").save(out)


def closeup(mod, out, look_id, file):
    scene = Scene(mod, look_id, file)
    shot(scene, camp_view(scene), CLOSEUP, f"{scene.kit.name} on {file}").convert("RGB").save(out)


NEW_MAP_LOOKS = (
    ("map-1.png", "woodcutter"),
    ("map-2.png", "picnic"),
    ("map-3.png", "ranger"),
    ("map-4.png", "beach"),
    ("map-5.png", "garden"),
    ("map-6.png", "plaza"),
    ("map-7.png", "hideout"),
    ("map-8.png", "topiary"),
    ("map-9.png", "restop"),
    ("map-10.png", "campfire"),
    ("map-11.png", "picnic"),
    ("b2w2-4.png", "ranger"),
    ("b2w2-12.png", "picnic"),
)


def new_maps(mod, out):
    panels = []
    sheet = read_json(mod / "assets" / "field" / "maps.json")
    here = {entry["file"] for entry in sheet["maps"]}
    for file, look_id in [pair for pair in NEW_MAP_LOOKS if pair[0] in here]:
        scene = Scene(mod, look_id, file)
        panels.append(shot(scene, camp_view(scene), 2, f"{file}: {scene.kit.name} on {scene.ground}"))
    sheet_of(panels, 3).convert("RGB").save(out)


def panels_of(sheet):
    pixels = np.asarray(sheet.convert("RGB")).astype(int)
    filled = np.abs(pixels - np.array(SHEET_FILL[:3])).sum(axis=2) > 12
    found = []
    for left in (0, sheet.width // 2):
        columns = filled[:, left : left + sheet.width // 2]
        rows = np.flatnonzero(columns.any(axis=1))
        starts = [row for position, row in enumerate(rows) if position == 0 or row - rows[position - 1] > 3]
        stops = [row for position, row in enumerate(rows) if position == len(rows) - 1 or rows[position + 1] - row > 3]
        for top, bottom in zip(starts, stops):
            wide = np.flatnonzero(columns[top : bottom + 1].any(axis=0))
            found.append((left + int(wide[0]), int(top), left + int(wide[-1]) + 1, int(bottom) + 1))
    return sorted(found, key=lambda box: (box[1] // 600, box[0]))


def before_after(mod, out, previous):
    before = Image.open(previous).convert("RGBA")
    boxes = panels_of(before)
    pairs = []
    for look_id, file in ROUND_TWO.items():
        box = boxes[ROUND_TWO_ORDER.index(look_id)]
        old = labelled(before.crop((box[0], box[1] + LABEL_HEIGHT, box[2], box[3])), f"round 2: {look_id}", 1)
        scene = Scene(mod, look_id, file)
        new = shot(scene, camp_view(scene), 1, f"round 3: {look_id}")
        pairs.extend([old, new])
    sheet_of(pairs, 2).convert("RGB").save(out)


def spill(mod, out, file, look_id):
    scene = Scene(mod, look_id, file)
    plain = labelled(scene.paint(scene.standing()), f"{scene.kit.name} on {file}: {counts(scene)}", 2)
    marked = labelled(scene.paint(scene.standing(), rings(scene)), "blue = inside, orange = outside, pink = points of interest", 2)
    sheet_of([plain, marked], 1).convert("RGB").save(out)


def campfire(mod, out):
    scene = Scene(mod, "campfire", "iberia-30.png")
    cx, cy = scene.camp_origin()
    flame = scene.kit.fx[0]
    frames = len(flame["frames"])
    x, y = cx + flame["x"], cy + flame["y"]
    view = (int(x) - 150, int(y) - 100, int(x) + 190, int(y) + 130)
    shots = []
    for number in range(frames):
        shot = scene.paint(scene.standing(), frame=number)
        shots.append(labelled(shot.crop(view), f"frame {number + 1} of {frames}", CLOSEUP))
    sheet_of(shots, 2).convert("RGB").save(out)


def timeline(file, look_id, seconds):
    return node("strollplan.mjs", "run", file, look_id, str(seconds))


def picks(frames):
    moves = [frame for frame in frames if frame["changed"]]
    return moves[:: max(1, len(moves) // 11)][:11]


def stroll(mod, out, look_id, file, seconds=60):
    scene = Scene(mod, look_id, file)
    data = timeline(file, look_id, seconds)
    path = [(frame["trainers"][0]["x"], frame["trainers"][0]["y"]) for frame in data["frames"]]

    def trail(canvas, ox, oy):
        ImageDraw.Draw(canvas).line([(x - ox, y - oy) for x, y in path], fill=PATH, width=1)

    panels = [labelled(scene.paint([], trail), f"{look_id}: path over {seconds}s", 1)]
    for frame in picks(data["frames"]):
        trainer = frame["trainers"][0]
        step = int(frame["t"] // WALK_FRAME_MS) if trainer["walking"] else None
        shot = scene.paint([(TRAINERS[0], {"x": trainer["x"], "y": trainer["y"]}, trainer["row"], step)])
        state = "walking" if trainer["walking"] else "standing"
        panels.append(labelled(shot, f"t={frame['t'] / 1000:.1f}s {state} facing {trainer['row']}", 1))
    sheet_of(panels, 3).convert("RGB").save(out)


def main(argv=None):
    parser = argparse.ArgumentParser(prog="compose.py", description="Draw camp looks over real maps")
    parser.add_argument("--mod", default=str(MOD))
    parser.add_argument("action", choices=("kits", "spill", "campfire", "stroll", "shelters", "matrix", "grounds", "closeup", "beforeafter", "newmaps"))
    parser.add_argument("--out", required=True)
    parser.add_argument("--look")
    parser.add_argument("--map")
    parser.add_argument("--debug", action="store_true")
    parser.add_argument("--previous")
    args = parser.parse_args(argv)
    mod = Path(args.mod)
    if args.action == "kits":
        kits_sheet(mod, args.out, args.debug)
    if args.action == "spill":
        spill(mod, args.out, args.map, args.look)
    if args.action == "shelters":
        shelters_sheet(mod, args.out)
    if args.action == "matrix":
        matrix_sheet(mod, args.out)
    if args.action == "grounds":
        field = mod / "assets" / "field"
        gridsheet.render(field, read_json(field / "camps" / "kits.json")["kits"], args.debug).save(args.out)
    if args.action == "closeup":
        closeup(mod, args.out, args.look, args.map)
    if args.action == "newmaps":
        new_maps(mod, args.out)
    if args.action == "beforeafter":
        before_after(mod, args.out, args.previous)
    if args.action == "campfire":
        campfire(mod, args.out)
    if args.action == "stroll":
        stroll(mod, args.out, args.look, args.map)


if __name__ == "__main__":
    sys.exit(main())
