import argparse
import json
import os
from pathlib import Path

from PIL import Image

from mascot_specs import ROOM, SPECS

MOD = Path(__file__).resolve().parents[2]
DATA = MOD / "shared" / "lib" / "harness" / "mascots.data.js"
DATA_HEAD = "export const MASCOT_ART = Object.freeze("
DATA_TAIL = ");\n"
PROGRAMS = Path.home() / ".config" / "herdr-app" / "programs.json"
ICON_FACTOR = 16
SHADOW = (0, 0, 0, 77)
FACTORS = (4, 2, 1)
RETINA = 2
SCALES = (1, 2)


class MascotError(Exception):
    pass


def frame_of(path, index):
    if not path.is_file():
        raise MascotError(f"missing sprite {path}")
    with Image.open(path) as sheet:
        if index >= getattr(sheet, "n_frames", 1):
            raise MascotError(f"{path.name} has no frame {index}")
        sheet.seek(index)
        return sheet.convert("RGBA")


def without_shadow(image):
    pixels = image.load()
    for y in range(image.height):
        for x in range(image.width):
            if pixels[x, y] == SHADOW:
                pixels[x, y] = (0, 0, 0, 0)
    return image


def is_blocky(image, factor):
    if image.width % factor or image.height % factor:
        return False
    small = image.resize((image.width // factor, image.height // factor), Image.NEAREST)
    return small.resize(image.size, Image.NEAREST).tobytes() == image.tobytes()


def reduced(frames):
    factor = next(candidate for candidate in FACTORS if all(is_blocky(frame, candidate) for frame in frames))
    return [frame.resize((frame.width // factor, frame.height // factor), Image.NEAREST) for frame in frames]


def native(image):
    box = image.getchannel("A").getbbox()
    if box is None:
        raise MascotError("the sprite is empty")
    return reduced([image.crop(box)])[0]


def art_of(source, file, index, window=None):
    image = without_shadow(frame_of(source / file, index))
    if window is None:
        return native(image)
    return reduced([image])[0].crop(window)


def scaled(image, factor):
    return image.resize((image.width * factor, image.height * factor), Image.NEAREST)


def walk_frames(source, file):
    path = source / file
    if not path.is_file():
        raise MascotError(f"missing sprite {path}")
    with Image.open(path) as sheet:
        count = getattr(sheet, "n_frames", 1)
        frames = []
        for index in range(count):
            sheet.seek(index)
            frames.append(without_shadow(sheet.convert("RGBA")))
    boxes = [frame.getchannel("A").getbbox() for frame in frames]
    if None in boxes:
        raise MascotError("a walk frame is empty")
    box = (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))
    return reduced([frame.crop(box) for frame in frames])


def write_walk(frames, out):
    written = []
    for index, frame in enumerate(frames):
        target = out / f"walk-{index}-{frame.width}x{frame.height}@{RETINA}x.png"
        scaled(frame, RETINA).save(target, optimize=True)
        written.append(target)
    return written


def seated(art):
    left = max(0, (art.width - ROOM[0]) // 2)
    top = max(0, art.height - ROOM[1])
    art = art.crop((left, top, min(art.width, left + ROOM[0]), art.height))
    room = Image.new("RGBA", ROOM)
    room.paste(art, ((ROOM[0] - art.width) // 2, ROOM[1] - art.height))
    return room


def state_art(source, file, index, window=None):
    return seated(art_of(source, file, index, window))


def build_states(source, out, states):
    written = []
    for name, spec in states.items():
        window = spec.get("window")
        frames = [state_art(source, spec["file"], index, window) for index in spec["frames"]]
        still = state_art(source, *spec["still"], window)
        for scale in SCALES:
            for suffix, density in (("", 1), (f"@{RETINA}x", RETINA)):
                still_target = out / f"still-{name}-s{scale}{suffix}.png"
                scaled(still, scale * density).save(still_target, optimize=True)
                written.append(still_target)
            for index, frame in enumerate(frames):
                frame_target = out / f"frame-{name}-{index}-s{scale}@{RETINA}x.png"
                scaled(frame, scale * RETINA).save(frame_target, optimize=True)
                written.append(frame_target)
    return written


def square_icon(art, factor):
    side = max(art.size) * factor
    big = scaled(art, factor)
    icon = Image.new("RGBA", (side, side))
    icon.paste(big, ((side - big.width) // 2, (side - big.height) // 2))
    return icon


def build_variants(source, out, variants):
    written = []
    sizes = {}
    for name, (picture, factor) in variants.items():
        art = art_of(source, *picture)
        sizes[name] = [art.width * factor, art.height * factor]
        for suffix, density in (("", 1), (f"@{RETINA}x", RETINA)):
            target = out / f"{name}{suffix}.png"
            scaled(art, factor * density).save(target, optimize=True)
            written.append(target)
    return written, sizes


def art_row(mascot_id, sizes, walk, spec):
    return {
        "small": sizes[f"{mascot_id}-18"],
        "large": sizes[f"{mascot_id}-36"],
        "sleep": sizes["sleep-19x14"],
        "room": list(ROOM),
        "walk": {"frame": list(walk[0].size), "ms": list(spec["walk"]["ms"]), "left": list(spec["walk"]["left"])},
        "states": {name: list(state["ms"]) for name, state in spec["states"].items()},
    }


def build(source, out, mascot_id):
    spec = SPECS[mascot_id]
    out.mkdir(parents=True, exist_ok=True)
    walk = walk_frames(source, spec["walk"]["file"])
    written = write_walk(walk, out)
    pictures, sizes = build_variants(source, out, spec["variants"])
    written.extend(pictures)
    written.extend(build_states(source, out, spec["states"]))
    icon = out / f"{mascot_id}-icon.png"
    square_icon(art_of(source, *spec["icon"]), ICON_FACTOR).save(icon, optimize=True)
    written.append(icon)
    return written, art_row(mascot_id, sizes, walk, spec)


def read_data(path):
    if not path.is_file():
        return {}
    text = path.read_text(encoding="utf-8")
    return json.loads(text.removeprefix(DATA_HEAD).removesuffix(DATA_TAIL))


def replace_text(path, text):
    temp = path.with_name(f"{path.name}.tmp")
    temp.write_text(text, encoding="utf-8")
    os.replace(temp, path)


def write_data(path, mascot_id, row):
    rows = {**read_data(path), mascot_id: row}
    body = json.dumps(dict(sorted(rows.items())), indent=2)
    replace_text(path, f"{DATA_HEAD}{body}{DATA_TAIL}")


def write_programs(path, program, icon):
    existing = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}
    programs = existing.setdefault("programs", {})
    programs[program] = {**programs.get(program, {}), "icon": icon, "tint": False}
    replace_text(path, json.dumps(existing, indent=2) + "\n")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--species", required=True)
    parser.add_argument("--id", required=True, choices=sorted(SPECS), dest="mascot_id")
    parser.add_argument("--source", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--data", type=Path, default=DATA)
    parser.add_argument("--programs", type=Path, nargs="?", const=PROGRAMS)
    args = parser.parse_args()
    spec = SPECS[args.mascot_id]
    if args.species != spec["species"]:
        raise MascotError(f"{args.mascot_id} is species {spec['species']}, not {args.species}")
    source = args.source or MOD / "assets" / "sprites" / args.species
    out = args.out or MOD / "assets" / "ui" / args.mascot_id
    written, row = build(source, out, args.mascot_id)
    for target in written:
        print(target)
    write_data(args.data, args.mascot_id, {"species": args.species, **row})
    print(args.data)
    if args.programs:
        write_programs(args.programs, spec["program"], f"mods/pokecode/assets/ui/{args.mascot_id}/{args.mascot_id}-icon.png")
        print(args.programs)


if __name__ == "__main__":
    main()
