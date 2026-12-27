import argparse
import json
import subprocess
import sys
from pathlib import Path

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


def write_image(image, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path)
    half = image.resize((max(1, image.width // 2), max(1, image.height // 2)), Image.LANCZOS)
    half.save(path.with_name(f"{path.stem}@half{path.suffix}"))


def blocked_rows(blocked):
    return ["".join("1" if cell else "0" for cell in row) for row in blocked]


def part_entry(folder, label, item):
    suffix = "-cap" if label == "cap" else ""
    file = f"{CAMPS}/parts/{item['name']}{suffix}.png"
    write_image(item["image"], folder / file)
    width, height = item["image"].size
    entry = {"file": file, "x": item["x"], "y": item["y"], "w": width, "h": height}
    if item["variants"]:
        entry["variants"] = {}
        for ground_class, image in item["variants"].items():
            entry["variants"][ground_class] = f"{CAMPS}/parts/{item['name']}{suffix}-{ground_class}.png"
            write_image(image, folder / entry["variants"][ground_class])
    return entry


def shelter_entry(folder, record):
    file = f"{CAMPS}/shelters/{record['id']}.png"
    write_image(record["image"], folder / file)
    return {"id": record["id"], "file": file, "x": record["x"], "y": record["y"], "w": record["image"].width, "h": record["image"].height, "cols": record["cols"], "rows": record["rows"], "foot": record["foot"], "door": record["door"]}


def shelters_of(folder, look, library):
    return {name: [shelter_entry(folder, shelters.describe(library, item)) for item in shelters.chain_of(look, name)] for name in ground.CLASSES}


def thumb_size(shelter):
    return [looks.COLS, looks.ROWS + shelter["rows"]]


def fx_entry(folder, look, effect):
    stem = f"{CAMPS}/{look.id}/{effect['kind']}"
    width, height = effect["frames"][0].size
    write_image(effect["frames"][0], folder / f"{stem}.png")
    frames = effect["frames"]
    frames[0].save(folder / f"{stem}.webp", save_all=True, append_images=frames[1:], duration=effect["ms"], loop=0, lossless=True)
    smaller = [frame.resize((max(1, width // 2), max(1, height // 2)), Image.LANCZOS) for frame in frames]
    smaller[0].save(folder / f"{stem}@half.webp", save_all=True, append_images=smaller[1:], duration=effect["ms"], loop=0, lossless=True)
    return {"file": f"{stem}.webp", "still": f"{stem}.png", "x": effect["x"], "y": effect["y"], "w": width, "h": height, "base": effect["base"]}


def thumb_of(kit, library, shelter):
    above = shelter["rows"] * TILE
    backdrop = Image.new("RGBA", (looks.SIZE[0], looks.SIZE[1] + above), THUMB_BACKDROP)
    backdrop.alpha_composite(shelter["image"], ((looks.SIZE[0] - shelter["image"].width) // 2, shelter["y"]))
    camp = Image.new("RGBA", looks.SIZE)
    camp.alpha_composite(ground.bake(kit.look, THUMB_CLASS, library))
    for body in kit.bodies:
        camp.alpha_composite(body["image"], (body["x"], body["y"]))
    for cap in kit.caps:
        camp.alpha_composite(cap["image"], (cap["x"], cap["y"]))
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
    homes = spotting.homes_of(pois, rows)
    return field, pois, residents, homes, rows


def build_kit(folder, look, library):
    kit = kitmod.Kit(look, library)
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
    shown = shelters.describe(library, shelters.chain_of(look, THUMB_CLASS)[0])
    thumb_of(kit, library, shown).save(folder / thumb)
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
        "shelters": shelters_of(folder, look, library),
    }
    return entry


def build(folder, only=None):
    library = parts.Parts()
    found = [look for look in looks.load() if only is None or look.id in only]
    entries = [build_kit(folder, look, library) for look in found]
    data = {"version": VERSION, "tile": TILE, "size": [looks.COLS, looks.ROWS], "classes": list(ground.CLASSES), "kits": entries}
    target = folder / CAMPS / "kits.json"
    return data, target


def classes_for(folder):
    sheet = json.loads((folder / "assets" / "field" / "maps.json").read_text())
    found = {}
    for entry in sheet["maps"]:
        camp = entry.get("camp", sheet["camp"])
        x, y, w, h = camp["rect"]
        with Image.open(folder / "assets" / "field" / entry["file"]) as source:
            crop = source.convert("RGB").crop((x * TILE, y * TILE, (x + w) * TILE, (y + h) * TILE))
        found[entry["file"]] = ground.classify(crop)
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
