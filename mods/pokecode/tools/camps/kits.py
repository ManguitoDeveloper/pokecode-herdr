import argparse
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

import ground
import kit as kitmod
import looks
import parts
import shelters
import spots as spotting

MOD = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
TILE = looks.TILE
VERSION = 3
CAMPS = "camps"
GROUNDS = ".camp-grounds.json"
THUMB_SCALE = 2
THUMB_SIZE = (84, 56)
THUMB_BACKDROP = (168, 232, 136, 255)
THUMB_CLASS = "grass"
RING = 2
NEAREST_FIRST = ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, 1), (1, -1), (-1, -1))
THEME_CLASSES = {"canyon": "earth", "forest": "teal"}


def write_image(image, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path)
    half = image.resize((max(1, image.width // 2), max(1, image.height // 2)), Image.LANCZOS)
    half.save(path.with_name(f"{path.stem}@half{path.suffix}"))


def blocked_rows(blocked):
    return ["".join("1" if cell else "0" for cell in row) for row in blocked]


def part_entry(folder, label, item):
    suffix = "-cap" if label == "cap" else ""
    stem = item.get("stem", item["name"])
    file = f"{CAMPS}/parts/{stem}{suffix}.png"
    write_image(item["image"], folder / file)
    width, height = item["image"].size
    entry = {"file": file, "x": item["x"], "y": item["y"], "w": width, "h": height}
    if item["variants"]:
        entry["variants"] = {}
        for ground_class, image in item["variants"].items():
            entry["variants"][ground_class] = f"{CAMPS}/parts/{stem}{suffix}-{ground_class}.png"
            write_image(image, folder / entry["variants"][ground_class])
    return entry


def shelter_entry(folder, record):
    file = f"{CAMPS}/shelters/{record['id']}.png"
    write_image(record["image"], folder / file)
    return {"id": record["id"], "file": file, "x": record["x"], "y": record["y"], "w": record["image"].width, "h": record["image"].height, "cols": record["cols"], "rows": record["rows"], "foot": record["foot"], "door": record["door"]}


def shelters_of(folder, shelter, library):
    return {name: [shelter_entry(folder, shelters.describe(library, item)) for item in shelters.chain_of(shelter, name)] for name in ground.CLASSES}


def thumb_shelter(library, shelter):
    return shelters.describe(library, shelters.chain_of(shelter, THUMB_CLASS)[0])


def thumb_size(shelter):
    return [looks.COLS, looks.ROWS + shelter["rows"]]


def ringed(frame, reach):
    pixels = np.array(frame.convert("RGBA"))
    known = pixels[..., 3] > 1
    rows, cols = known.shape
    for _ in range(reach):
        wide, seen = np.pad(pixels, ((1, 1), (1, 1), (0, 0))), np.pad(known, 1)
        for dx, dy in NEAREST_FIRST:
            near = slice(1 + dy, 1 + dy + rows), slice(1 + dx, 1 + dx + cols)
            taken = seen[near] & ~known
            pixels[taken] = wide[near][taken]
            pixels[taken, 3] = 1
            known |= taken
    return Image.fromarray(pixels)


def save_moving(frames, path, ms, reach):
    shown = [ringed(frame, reach) for frame in frames]
    shown[0].save(path, save_all=True, append_images=shown[1:], duration=ms, loop=0, lossless=True)


def fx_entry(folder, look, effect):
    stem = f"{CAMPS}/{look.id}/{effect['kind']}"
    width, height = effect["frames"][0].size
    write_image(effect.get("still", effect["frames"][0]), folder / f"{stem}.png")
    frames = effect["frames"]
    save_moving(frames, folder / f"{stem}.webp", effect["ms"], RING)
    smaller = [frame.resize((max(1, width // 2), max(1, height // 2)), Image.LANCZOS) for frame in frames]
    save_moving(smaller, folder / f"{stem}@half.webp", effect["ms"], RING // 2)
    return {"file": f"{stem}.webp", "still": f"{stem}.png", "x": effect["x"], "y": effect["y"], "w": width, "h": height, "base": effect["base"]}


def thumb_of(floor, bodies, caps, shelter):
    above = shelter["rows"] * TILE
    backdrop = Image.new("RGBA", (looks.SIZE[0], looks.SIZE[1] + above), THUMB_BACKDROP)
    backdrop.alpha_composite(shelter["image"], ((looks.SIZE[0] - shelter["image"].width) // 2, shelter["y"]))
    camp = Image.new("RGBA", looks.SIZE)
    camp.alpha_composite(floor)
    for layer in (*bodies, *caps):
        camp.alpha_composite(layer["image"], (layer["x"], layer["y"]))
    backdrop.alpha_composite(camp, (0, above))
    scale = min(THUMB_SIZE[0] * THUMB_SCALE / backdrop.width, THUMB_SIZE[1] * THUMB_SCALE / backdrop.height)
    return backdrop.resize((round(backdrop.width * scale), round(backdrop.height * scale)), Image.LANCZOS)


def seat_plan(kit):
    field = spotting.Field(kit)
    pois = spotting.prop_pois(kit, field, kit.look.pois)
    standing = [(p["x"], p["y"]) for p in pois]
    residents = spotting.choose(kit, field, standing, [spotting.EXIT])
    if not pois:
        raise SystemExit(f"{kit.look.id}: no point of interest can be stood at")
    pois = pois + spotting.seat_pois(field, residents, pois)
    rows = spotting.walk_rows(field, residents)
    homes = spotting.homes_of(pois, rows, field)
    return field, pois, residents, homes, rows


def build_kit(folder, kit):
    look, library = kit.look, kit.library
    field, pois, residents, homes, rows = seat_plan(kit)
    stands = [(p["x"], p["y"]) for p in pois]
    trainers = [[p["x"], p["y"]] for p in homes]
    found = spotting.problems(kit, residents, pois, trainers, rows, field)
    if found:
        raise SystemExit(f"{look.id}: " + "; ".join(found))
    for ground_class in ground.CLASSES:
        write_image(ground.bake(look, ground_class, library).convert("RGBA"), folder / CAMPS / look.id / f"ground-{ground_class}.png")
    thumb = f"{CAMPS}/thumbs/{look.id}.png"
    (folder / CAMPS / "thumbs").mkdir(parents=True, exist_ok=True)
    shown = thumb_shelter(library, look.shelter)
    thumb_of(ground.bake(look, THUMB_CLASS, library), kit.bodies, kit.caps, shown).save(folder / thumb)
    entry = {
        "id": look.id,
        "name": look.name,
        "note": look.note,
        "ground": f"{CAMPS}/{look.id}/ground-{{class}}.png",
        "bodies": [dict(part_entry(folder, "body", body), base=body["base"]) for body in kit.bodies],
        "caps": [dict(part_entry(folder, "cap", cap), base=cap["base"]) for cap in kit.caps],
        "blocked": blocked_rows(kit.blocked),
        "floor": ["".join("1" if cell else "0" for cell in row) for row in kit.look.cells()],
        "fx": [fx_entry(folder, look, effect) for effect in kit.fx],
        "spots": [list(point) for point in residents],
        "rooms": [spotting.room_of(field, point, residents, stands) for point in residents],
        "seats": spotting.SEATS,
        "trainers": trainers,
        "pois": pois,
        "walk": rows,
        "exit": list(spotting.EXIT),
        "thumb": thumb,
        "thumbSize": thumb_size(shown),
        "shelters": shelters_of(folder, look.shelter, library),
    }
    return entry


def layers_of(folder, items):
    return [{**item, "image": Image.open(folder / item["file"]).convert("RGBA")} for item in items]


def resheltered(folder, spec, entry, library):
    shown = thumb_shelter(library, spec["shelter"])
    floor = Image.open(folder / entry["ground"].replace("{class}", THUMB_CLASS))
    thumb_of(floor, layers_of(folder, entry["bodies"]), layers_of(folder, entry["caps"]), shown).save(folder / entry["thumb"])
    return {**entry, "thumbSize": thumb_size(shown), "shelters": shelters_of(folder, spec["shelter"], library)}


def sheet_data(entries):
    return {"version": VERSION, "tile": TILE, "size": [looks.COLS, looks.ROWS], "classes": list(ground.CLASSES), "kits": entries}


def entries_of(folder):
    path = folder / CAMPS / "kits.json"
    if not path.is_file():
        return {}
    return {entry["id"]: entry for entry in json.loads(path.read_text())["kits"]}


def build(folder, only=None, table=looks.TABLE):
    library = parts.Parts()
    specs = looks.specs(table)
    drawn = [spec["id"] for spec in specs if "props" not in spec]
    old = entries_of(folder)
    missing = [ident for ident in drawn if ident not in old]
    if missing:
        sys.exit(f"drawn camps without a kit, run campmap.py on their bundle first: {', '.join(missing)}")
    entries = {spec["id"]: resheltered(folder, spec, old[spec["id"]], library) for spec in specs if spec["id"] in drawn and (only is None or spec["id"] in only)}
    entries.update({ident: old[ident] for ident in drawn if ident not in entries})
    for look in looks.load(table):
        if only is None or look.id in only:
            entries[look.id] = build_kit(folder, kitmod.Kit(look, library))
    return sheet_data([entries[spec["id"]] for spec in specs if spec["id"] in entries]), folder / CAMPS / "kits.json"


def classes_for(folder):
    sheet = json.loads((folder / "assets" / "field" / "maps.json").read_text())
    held = folder / "assets" / "field" / GROUNDS
    found = json.loads(held.read_text())["maps"] if held.is_file() else {}
    for entry in sheet["maps"]:
        camp = entry.get("camp", sheet["camp"])
        x, y, w, h = camp["rect"]
        with Image.open(folder / "assets" / "field" / entry["file"]) as source:
            crop = source.convert("RGB").crop((x * TILE, y * TILE, (x + w) * TILE, (y + h) * TILE))
        found[entry["file"]] = THEME_CLASSES.get(entry.get("theme")) or ground.classify(crop)
    return {"version": VERSION, "maps": found}


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")


def check_placement():
    result = subprocess.run(["node", str(HERE / "placement.mjs"), "check"], capture_output=True, text=True)
    if result.returncode != 0:
        sys.exit("placement failed:\n" + result.stderr)


def main(argv=None):
    parser = argparse.ArgumentParser(prog="kits.py", description="Build the camp looks into a mod folder")
    parser.add_argument("--mod", default=str(MOD))
    parser.add_argument("--only", nargs="*")
    args = parser.parse_args(argv)
    folder = Path(args.mod)
    data, target = build(folder / "assets" / "field", args.only)
    write_json(target, data)
    write_json(folder / "assets" / "field" / GROUNDS, classes_for(folder))
    if args.only is None:
        check_placement()
    print(f"{len(data['kits'])} looks -> {target}")


if __name__ == "__main__":
    sys.exit(main())
