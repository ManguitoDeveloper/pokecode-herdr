import argparse
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path

MOD = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(MOD / "tools" / "iberia"))

import campsite
import custombundle
from custombundle import BundleError

MANIFEST = "bundle.json"
FORMAT = "pokecode-builtin"
VERSION = 1
SOURCE = "generated"
MARGIN = 2
CAMP_ROWS, CAMP_COLS = campsite.RECT_SIZE[1], campsite.RECT_SIZE[0]
MAP_FILE = re.compile(r"map-([1-9][0-9]?)\.png")
ORIGINS = ("layout", "owner")
LOOKS = MOD / "tools" / "camps" / "looks.json"


def whole(key, value, label, low=0):
    if type(value) is not int or value < low:
        raise BundleError(f"{key}: {label} must be a whole number from {low}")
    return value


def text(key, value, label):
    if not isinstance(value, str) or not value.strip():
        raise BundleError(f"{key}: {label} is empty")
    return value


def listed(key, value, label):
    if not isinstance(value, list):
        raise BundleError(f"{key}: {label} is not a list")
    return value


def fields(key, value, label, names):
    if not isinstance(value, dict) or not set(names) <= set(value):
        raise BundleError(f"{key}: {label} needs {', '.join(names)}")
    return value


def manifest(bundle):
    data = custombundle.parsed(bundle / MANIFEST)
    if not isinstance(data, dict) or data.get("format") != FORMAT:
        raise BundleError(f"{MANIFEST}: format is not {FORMAT}")
    if type(data.get("version")) is not int or data["version"] != VERSION:
        raise BundleError(f"{MANIFEST}: unknown version {data.get('version')!r}")
    maps = listed(MANIFEST, data.get("maps"), "maps")
    camps = listed(MANIFEST, data.get("camps"), "camps")
    if not maps and not camps:
        raise BundleError(f"{MANIFEST}: it holds no map and no camp")
    return maps, camps


def source_of(key, bundle, raw):
    name = f"sources/{key}.json"
    path = custombundle.inside(key, bundle, name)
    if raw.get("sourceSha256") != hashlib.sha256(path.read_bytes()).hexdigest():
        raise BundleError(f"{key}: sourceSha256 does not match {name}")
    if not isinstance(custombundle.parsed(path), dict):
        raise BundleError(f"{key}: {name} is not an object")
    return path


def camp_of(key, raw, walk, cols, rows):
    camp = fields(key, raw.get("camp"), "camp", ["rect"])
    rect = camp["rect"]
    if not isinstance(rect, list) or len(rect) != 4 or any(type(n) is not int for n in rect) or rect[2:] != list(campsite.RECT_SIZE):
        raise BundleError(f"{key}: camp rect must be x, y, {CAMP_COLS}, {CAMP_ROWS}")
    x, y, width, height = rect
    if x < MARGIN or y < MARGIN or x + width > cols - MARGIN or y + height > rows - MARGIN:
        raise BundleError(f"{key}: camp rect must stay {MARGIN} tiles from the edge")
    if any(set(line[x : x + width]) != {"1"} for line in walk[y : y + height]):
        raise BundleError(f"{key}: camp rect is not open ground")
    shape = campsite.geometry(rect)
    if any(name not in shape or shape[name] != value for name, value in camp.items()):
        raise BundleError(f"{key}: camp seats do not match its rect")
    return shape


def water_of(key, bundle, raw, cols, rows, tile):
    number = key.removeprefix("map-")
    pattern = re.compile(rf"water-{number}-[1-9][0-9]?\.webp")
    found = []
    for water in listed(key, raw.get("water"), "water"):
        fields(key, water, "water", ["file", "half", "rect"])
        name = water["file"]
        if not isinstance(name, str) or not pattern.fullmatch(name) or water["half"] != f"{name[:-5]}@half.webp":
            raise BundleError(f"{key}: water files must be water-{number}-K.webp and its @half")
        rect = water["rect"]
        if not isinstance(rect, list) or len(rect) != 4:
            raise BundleError(f"{key}: {name} needs a rect of x, y, width, height")
        x, y = (whole(key, value, "water position") for value in rect[:2])
        width, height = (whole(key, value, "water size", 1) for value in rect[2:])
        if x + width > cols or y + height > rows:
            raise BundleError(f"{key}: {name} lies outside the map")
        for picture, scale in ((name, tile), (water["half"], tile // 2)):
            wanted = (width * scale, height * scale)
            if custombundle.picture_size(key, bundle, picture, lambda seen: seen == wanted, "WEBP") != wanted:
                raise BundleError(f"{key}: {picture} must be {wanted[0]}x{wanted[1]}")
        found.append({"file": name, "half": water["half"], "rect": rect})
    if len({water["file"] for water in found}) != len(found):
        raise BundleError(f"{key}: a water file is listed twice")
    return found


def map_of(bundle, raw, sheet):
    name = raw.get("file") if isinstance(raw, dict) else None
    if not isinstance(name, str) or not MAP_FILE.fullmatch(name):
        raise BundleError(f"{MANIFEST}: a map needs a file named map-N.png")
    key = name[: -len(".png")]
    names = custombundle.names_of(key, {**raw, "over": raw.get("over")})
    cols, rows, tile = sheet["cols"], sheet["rows"], sheet["tile"]
    if (raw.get("cols"), raw.get("rows"), raw.get("seed"), raw.get("source")) != (cols, rows, 0, SOURCE):
        raise BundleError(f"{key}: cols {cols}, rows {rows}, seed 0 and source {SOURCE} are required")
    walk = custombundle.grid_of(key, raw, "walk", cols, rows)
    bush = custombundle.grid_of(key, raw, "bush", cols, rows, custombundle.BUSH_CELLS)
    camp = camp_of(key, raw, walk, cols, rows)
    water = water_of(key, bundle, raw, cols, rows, tile)
    custombundle.check_pictures(key, bundle, names, (cols * tile, rows * tile))
    packs = packs_of(key, raw)
    origin = origin_of(key, raw)
    entry = {
        "file": names["file"],
        "half": names["half"],
        "seed": 0,
        "theme": text(key, raw.get("theme"), "theme"),
        "walk": walk,
        "name": text(key, raw.get("name"), "name"),
        "camp": camp,
        "over": names["over"],
        "source": SOURCE,
        "thumb": names["thumb"],
    }
    if water:
        entry["water"] = water
    if any(set(line) != {"0"} for line in bush):
        entry["bush"] = bush
    custombundle.add_covered(entry, bundle, tile)
    pictures = [names["file"], names["half"], names["thumb"], names["over"], f"{key}-over@half.png"]
    pictures += [water_name for item in water for water_name in (item["file"], item["half"])]
    return {"key": key, "entry": entry, "pictures": pictures, "source": source_of(key, bundle, raw), "packs": packs, "origin": origin}


def box_of(key, bundle, item, label, pictures):
    fields(key, item, label, ["x", "y", "w", "h", "base", *pictures])
    for name in ("x", "y", "base"):
        if type(item[name]) is not int:
            raise BundleError(f"{key}: {label} {name} must be a whole number")
    for name in ("w", "h"):
        whole(key, item[name], f"{label} {name}", 1)
    for name in pictures:
        custombundle.inside(key, bundle, text(key, item[name], f"{label} {name}"))


def origin_of(key, raw):
    origin = raw.get("origin", ORIGINS[0])
    if origin not in ORIGINS:
        raise BundleError(f"{key}: origin must be {' or '.join(ORIGINS)}")
    return origin


def packs_of(key, raw):
    return [text(key, pack, "pack") for pack in listed(key, raw.get("packs", []), "packs")]


def guard(sources, held, key, origin):
    source = Path(sources) / f"{key}.json"
    if origin == "owner" or not held or not source.is_file():
        return
    if held.get("origin") == "owner" or hashlib.sha256(source.read_bytes()).hexdigest() != held.get("sha256"):
        raise BundleError(f"{key}: the copy in {sources} was edited by hand, so a layout does not replace it. To start over, move {source} away")


def camp_record(bundle, raw, known):
    ident = raw.get("id") if isinstance(raw, dict) else None
    if not isinstance(ident, str) or ident not in known:
        raise BundleError(f"{MANIFEST}: unknown camp {ident!r}")
    key = f"camp-{ident}"
    floors = raw.get("floors")
    if not isinstance(floors, dict) or not floors or not all(isinstance(value, str) for value in floors.values()):
        raise BundleError(f"{key}: floors must name a floor for each ground class")
    for name in ("cells", "blocked"):
        custombundle.grid_of(key, raw, name, CAMP_COLS, CAMP_ROWS)
    for piece in listed(key, raw.get("pieces"), "pieces"):
        capped = isinstance(piece, dict) and "cap" in piece
        box_of(key, bundle, piece, "piece", ["file", *(["cap"] if capped else [])])
        text(key, piece.get("item"), "piece item")
    for effect in listed(key, raw.get("fx"), "fx"):
        box_of(key, bundle, effect, "fx", ["file", "still"])
    return {"key": key, "id": ident, "source": source_of(key, bundle, raw), "packs": packs_of(key, raw), "origin": origin_of(key, raw)}


def unique(keys):
    if len(set(keys)) != len(keys):
        raise BundleError(f"{MANIFEST}: a map or camp is listed twice")


def read_sheet(field):
    sheet = custombundle.parsed(field / "maps.json")
    if sheet.get("version") != 2:
        raise BundleError("maps.json: unknown version")
    return sheet


def read_index(sources):
    path = sources / "index.json"
    if not path.is_file():
        if any(Path(sources).glob("*.json")):
            raise BundleError(f"{path} is missing beside saved sources, so an edit could be lost. Restore it, or move {sources} away")
        return {"version": VERSION, "maps": {}, "camps": {}}
    return custombundle.parsed(path)


def placed(entries, new):
    out = list(entries)
    for entry in new:
        same = [at for at, old in enumerate(out) if old["file"] == entry["file"]]
        if same:
            out[same[0]] = entry
            continue
        last = max((at for at, old in enumerate(out) if old.get("source") == SOURCE), default=-1)
        out.insert(last + 1, entry)
    return out


def sha_to_keep(held, found):
    digest = hashlib.sha256(found["source"].read_bytes()).hexdigest()
    return held.get("sha256", digest) if found["origin"] == "owner" else digest


def indexed(index, maps, camps):
    for found in maps:
        entry = found["entry"]
        held = index["maps"].get(found["key"], {})
        index["maps"][found["key"]] = {
            "name": entry["name"],
            "theme": entry["theme"],
            "campAt": entry["camp"]["rect"][:2],
            "packs": found["packs"],
            "sha256": sha_to_keep(held, found),
            "origin": found["origin"],
        }
    for camp in camps:
        held = index["camps"].get(camp["id"], {})
        index["camps"][camp["id"]] = {"packs": camp["packs"], "sha256": sha_to_keep(held, camp), "origin": camp["origin"]}
    return index


def stale_water(before, after):
    named = lambda entries: {name for entry in entries for water in entry.get("water", []) for name in (water["file"], water["half"])}
    return named(before) - named(after)


def staged(target, fill, pending):
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_name(f".{target.name}.new")
    pending.append((temporary, target))
    fill(temporary)


def replace_all(copies, texts):
    pending = []
    try:
        for origin, target in copies:
            staged(target, lambda temporary: shutil.copyfile(origin, temporary), pending)
        for target, value in texts:
            staged(target, lambda temporary: temporary.write_text(value, encoding="utf-8"), pending)
        for temporary, target in pending:
            temporary.replace(target)
    finally:
        for temporary, _ in pending:
            temporary.unlink(missing_ok=True)


def take(bundle, field, sources):
    bundle, field, sources = Path(bundle), Path(field), Path(sources)
    raw_maps, raw_camps = manifest(bundle)
    sheet = read_sheet(field)
    index = read_index(sources)
    known = {look["id"] for look in custombundle.parsed(LOOKS)["looks"]}
    maps = [map_of(bundle, raw, sheet) for raw in raw_maps]
    camps = [camp_record(bundle, raw, known) for raw in raw_camps]
    unique([found["key"] for found in maps + camps])
    for found in maps:
        guard(sources, index["maps"].get(found["key"]), found["key"], found["origin"])
    for camp in camps:
        guard(sources, index["camps"].get(camp["id"]), camp["key"], camp["origin"])
    before = sheet["maps"]
    sheet["maps"] = placed(before, [found["entry"] for found in maps])
    index = indexed(index, maps, camps)
    copies = [(bundle / name, field / name) for found in maps for name in found["pictures"]]
    copies += [(found["source"], sources / f"{found['key']}.json") for found in maps + camps]
    texts = [
        (field / "maps.json", json.dumps(sheet, separators=(",", ":"), ensure_ascii=False)),
        (sources / "index.json", json.dumps(index, indent=2, ensure_ascii=False, sort_keys=True) + "\n"),
    ]
    replace_all(copies, texts)
    for name in stale_water(before, sheet["maps"]):
        (field / name).unlink(missing_ok=True)
    return len(maps), len(camps)


def main():
    parser = argparse.ArgumentParser(prog="builtin.py")
    parser.add_argument("bundle")
    parser.add_argument("--field", default=str(MOD / "assets" / "field"))
    parser.add_argument("--sources", default=str(MOD.parents[1] / "map-sources"))
    args = parser.parse_args()
    try:
        maps, camps = take(args.bundle, args.field, args.sources)
    except (BundleError, OSError) as error:
        print(f"Blocked: {error}", file=sys.stderr)
        return 1
    print(f"maps {maps} camps {camps}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
