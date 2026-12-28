import json
import re
from pathlib import Path

from PIL import Image

import camp
import customspot
import thumbs

MANIFEST = "custom.json"
FORMAT = "pokecode-maps"
VERSION = 1
SOURCE = "custom"
FILE = re.compile(r"custom-[a-z0-9-]{1,48}\.png")
GRIDS = ("open", "walk")
CLOSED_OPEN = "01"
BUSH_CELLS = "012"
SOLID_ALPHA = 128


class BundleError(ValueError):
    pass


def parsed(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise BundleError(f"{path.name}: not readable JSON ({error})") from error


def listed(data):
    if not isinstance(data, dict) or data.get("format") != FORMAT:
        raise BundleError(f"{MANIFEST}: format is not {FORMAT}")
    version = data.get("version")
    if type(version) is not int or version != VERSION:
        raise BundleError(f"{MANIFEST}: unknown version {version!r}")
    if not isinstance(data.get("maps"), list):
        raise BundleError(f"{MANIFEST}: maps is not a list")
    return data["maps"]


def key_of(raw, index):
    name = raw.get("file") if isinstance(raw, dict) else None
    if not isinstance(name, str) or not FILE.fullmatch(name):
        raise BundleError(f"{MANIFEST}: map {index} needs a file named custom-<slug>.png")
    return name[: -len(".png")]


def names_of(key, raw):
    names = {"file": f"{key}.png", "half": f"{key}@half.png", "thumb": f"thumbs/{key}.png"}
    if "over" in raw:
        names["over"] = f"{key}-over.png"
    for field, name in names.items():
        if raw.get(field) != name:
            raise BundleError(f"{key}: {field} must be {name}")
    return names


def size_of(key, raw, field):
    value = raw.get(field)
    if type(value) is not int or value < 1:
        raise BundleError(f"{key}: {field} must be a whole number above 0")
    return value


def grid_of(key, raw, field, cols, rows, cells=CLOSED_OPEN):
    lines = raw.get(field)
    if not isinstance(lines, list) or len(lines) != rows:
        raise BundleError(f"{key}: {field} must have {rows} rows")
    for line in lines:
        if not isinstance(line, str) or len(line) != cols or not set(line) <= set(cells):
            raise BundleError(f"{key}: every {field} row must be {cols} characters of {' and '.join(cells)}")
    return lines


def inside(key, folder, name):
    path = folder / name
    if Path(name).is_absolute() or not path.is_file() or path.resolve() != folder.resolve() / name:
        raise BundleError(f"{key}: {name} is missing or is a link")
    return path


def picture_size(key, folder, name, fits, kind="PNG"):
    path = inside(key, folder, name)
    try:
        with Image.open(path, formats=(kind,)) as image:
            if fits(image.size):
                image.load()
            return image.size
    except (OSError, SyntaxError, ValueError, Image.DecompressionBombError) as error:
        raise BundleError(f"{key}: {name} is not a readable {kind}") from error


def thumb_fits(size):
    return size[0] <= thumbs.THUMB_WIDTH and size[1] <= thumbs.THUMB_HEIGHT


def check_pictures(key, folder, names, full):
    half = (full[0] // 2, full[1] // 2)
    wanted = {names["file"]: full, names["half"]: half}
    if "over" in names:
        wanted[names["over"]] = full
        wanted[f"{key}-over@half.png"] = half
    for name, size in wanted.items():
        found = picture_size(key, folder, name, lambda seen: seen == size)
        if found != size:
            raise BundleError(f"{key}: {name} is {found[0]}x{found[1]}, expected {size[0]}x{size[1]}")
    width, height = picture_size(key, folder, names["thumb"], thumb_fits)
    if not thumb_fits((width, height)):
        raise BundleError(f"{key}: {names['thumb']} is larger than {thumbs.THUMB_WIDTH}x{thumbs.THUMB_HEIGHT}")


def covered_rows(path, tile):
    with Image.open(path) as image:
        solid = image.convert("RGBA").getchannel("A").point(lambda alpha: 255 if alpha > SOLID_ALPHA else 0)
    cells = solid.reduce(tile)
    cols, rows = cells.size
    return ["".join("1" if cells.getpixel((col, row)) > SOLID_ALPHA else "0" for col in range(cols)) for row in range(rows)]


def add_covered(entry, folder, tile):
    if "over" not in entry:
        return
    covered = covered_rows(folder / entry["over"], tile)
    if any("1" in line for line in covered):
        entry["covered"] = covered


def checked(folder, raw, index, tile):
    key = key_of(raw, index)
    if raw.get("source") != SOURCE:
        raise BundleError(f"{key}: source must be {SOURCE}")
    if not isinstance(raw.get("name"), str) or not raw["name"].strip():
        raise BundleError(f"{key}: name is empty")
    names = names_of(key, raw)
    cols, rows = (size_of(key, raw, field) for field in ("cols", "rows"))
    grids = {field: grid_of(key, raw, field, cols, rows) for field in GRIDS}
    if "bush" in raw:
        grids["bush"] = grid_of(key, raw, "bush", cols, rows, BUSH_CELLS)
    check_pictures(key, folder, names, (cols * tile, rows * tile))
    entry = {**names, **grids, "seed": 0, "theme": SOURCE, "source": SOURCE, "name": raw["name"], "cols": cols, "rows": rows}
    add_covered(entry, folder, tile)
    return entry


def read(folder, field):
    folder = Path(folder)
    if not (folder / MANIFEST).is_file():
        return []
    maps = listed(parsed(folder / MANIFEST))
    sheet = parsed(Path(field) / "maps.json")
    entries = [checked(folder, raw, index, sheet["tile"]) for index, raw in enumerate(maps, 1)]
    if len({entry["file"] for entry in entries}) != len(entries):
        raise BundleError(f"{MANIFEST}: a map is listed twice")
    names = [name for entry in entries for name in (entry["file"], entry.get("over")) if name]
    if len(set(names)) != len(names):
        raise BundleError(f"{MANIFEST}: two maps share a picture name")
    shape = camp.relative(sheet["camp"])
    for entry in entries:
        try:
            customspot.settle(entry, shape)
        except camp.NoCampSpot as error:
            raise BundleError(f"{Path(entry['file']).stem}: {error}") from error
    return entries
