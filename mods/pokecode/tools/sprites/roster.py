import argparse
import json
import math
import os
import re
import shutil
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageFile, ImageOps

import debut
import dsrip
import gait
import sheetkey
import trainer
import trainer_overrides
from common import DENSITY, MOD, STATE, link_tree, normalize, png_bytes, same_file, scaled, write_bytes

SOURCE = Path.home() / "Downloads" / "pokemon-characters"
CACHE = STATE / "roster"
INDEX = "roster.json"
PORTRAIT = "portrait.png"
GROUPS = ("protagonists", "rivals", "gym-leaders", "elite-four", "champions", "frontier-brains", "professors")
BY_FOLDER = ("protagonists",)
SOURCES = ("indigo", "insurgence")
SHEET = re.compile(r"^overworld-([a-z0-9]+)-(.+)\.png$", re.IGNORECASE)
MODES = {"bike", "run", "surf", "fish", "fishsurf", "dive", "offset"}
CAMEL = re.compile(r"(?<=[a-z])(?=[A-Z])")
WORD_BREAK = re.compile(r"[_-]+")
GROUP_HINTS = {
    "gym-leaders": ("gymleader", "gym-leader"),
    "elite-four": ("elite4", "elite-4"),
    "champions": ("champion",),
}
GRID_ASPECT = (0.8, 1.2)
REFERENCE_HEIGHT = 58
MAX_SCALE = 4
PROTAGONIST = re.compile(r"^\d+[a-z]?-([a-z]+)-(.+)$")
ALT_LOOK = re.compile(r"(?<=[a-z])(?:Ari[ao]|Negr[ao])$")
PREFERRED_LOOK = re.compile(r"(?<=[a-z])Neutr[ao]$")
SHEET_PICKS = {
    "protagonists_01_kanto_red": "overworld-indigo-POKEMONTRAINER_RojoNeutro.png",
}
PROTAGONISTS_AMONG_CHAMPIONS = ("Ethan", "Lyra", "Brendan", "Hilbert", "Hilda", "Nate", "Rosa", "Calem", "Lucas")
PLACEMENT = {
    **{("champions", name): None for name in PROTAGONISTS_AMONG_CHAMPIONS},
    ("champions", "Kris"): ("protagonists", "02-johto-kris"),
}
ALIASES = {
    "champions_ethan": "protagonists_02_johto_ethan",
    "champions_lyra": "protagonists_02_johto_lyra",
    "champions_brendan": "protagonists_03_hoenn_brendan",
    "champions_hilbert": "protagonists_05_unova_hilbert",
    "champions_hilda": "protagonists_05_unova_hilda",
    "champions_nate": "protagonists_05b_unova_nate",
    "champions_rosa": "protagonists_05b_unova_rosa",
    "champions_calem": "protagonists_06_kalos_calem",
    "champions_lucas": "protagonists_04_sinnoh_lucas",
    "champions_kris": "protagonists_02_johto_kris",
}
FACING_NAMES = [facing for facing, _ in trainer.FACINGS]
FALLBACKS = {
    "down": ("up", "left", "right"),
    "left": ("right", "down", "up"),
    "right": ("left", "down", "up"),
    "up": ("down", "left", "right"),
}
PORTRAIT_BOX = (260, 256)
PORTRAIT_GROWTH = 1.4
PORTRAIT_FIT = tuple(round(side * PORTRAIT_GROWTH) for side in PORTRAIT_BOX)
PORTRAIT_ZOOM = 2
PORTRAIT_COLOURS = 128
BUST_HEIGHT = 0.4
MAX_ASPECT = 1.6
SPARSE_COLUMN = 0.12
FADE_SHARE = 0.1
BUST_CROPS = {
    "rivals_n": (0.0, 0.0, 1.0, 0.55),
    "gym_leaders_agatha": (0.0, 0.0, 1.0, 0.55),
    "gym_leaders_avery": (0.0, 0.0, 1.0, 0.55),
    "gym_leaders_chuck": (0.0, 0.02, 1.0, 0.36),
    "gym_leaders_crasher_wake": (0.0, 0.0, 1.0, 0.36),
    "gym_leaders_elesa": (0.0, 0.0, 1.0, 0.55),
    "gym_leaders_fantina": (0.0, 0.0, 1.0, 0.55),
    "gym_leaders_grant": (0.0, 0.17, 1.0, 0.47),
    "gym_leaders_iris": (0.0, 0.0, 1.0, 0.6),
    "gym_leaders_janine": (0.0, 0.0, 1.0, 0.5),
    "gym_leaders_koga": (0.0, 0.0, 1.0, 0.5),
    "gym_leaders_korrina": (0.0, 0.0, 1.0, 0.55),
    "gym_leaders_melony": (0.0, 0.0, 1.0, 0.55),
    "gym_leaders_olympia": (0.0, 0.0, 1.0, 0.55),
    "gym_leaders_opal": (0.0, 0.0, 1.0, 0.30),
    "gym_leaders_roxie": (0.0, 0.0, 1.0, 0.55),
    "gym_leaders_winona": (0.0, 0.0, 1.0, 0.32),
    "elite_four_bruno": (0.0, 0.0, 1.0, 0.56),
    "elite_four_caitlin": (0.0, 0.0, 1.0, 0.55),
    "elite_four_marshal": (0.0, 0.05, 1.0, 0.42),
    "frontier_brains_evelyn": (0.0, 0.0, 1.0, 0.55),
    "frontier_brains_morgan": (0.0, 0.0, 1.0, 0.55),
    "frontier_brains_nita": (0.0, 0.0, 1.0, 0.55),
}
STAND_SCALES = {
    "rivals_trevor": 1,
}
ALPHA_FLOOR = 8
FEET_MARGIN = 2


def load_rgba(path):
    with Image.open(path) as source:
        return source.convert("RGBA")


def read_rgba(path):
    try:
        return load_rgba(path)
    except OSError:
        ImageFile.LOAD_TRUNCATED_IMAGES = True
        try:
            return load_rgba(path)
        finally:
            ImageFile.LOAD_TRUNCATED_IMAGES = False


def words(text):
    return CAMEL.sub(" ", text.replace("-", " "))


def describe(group, folder):
    if group == "protagonists":
        found = PROTAGONIST.match(folder)
        if found:
            return words(found.group(2)).title(), words(found.group(1)).title()
    return words(folder), ""


def trainer_id(group, folder):
    return f"{normalize(group)}_{normalize(folder)}"


def tail_words(stem):
    parts = WORD_BREAK.split(stem)[1:]
    return [word.lower() for part in parts for word in CAMEL.split(part)]


def is_mode(stem):
    return any(word in MODES for word in tail_words(stem))


def has_look(stem, pattern):
    return any(pattern.search(token) for token in stem.split("_"))


def source_rank(source):
    if source in SOURCES:
        return SOURCES.index(source)
    return len(SOURCES)


def off_grid(path, source):
    if source in SOURCES:
        return False
    try:
        with Image.open(path) as sheet:
            width, height = sheet.size
    except OSError:
        return False
    low, high = GRID_ASPECT
    return not (width % trainer.COLS == 0 and low <= width / height <= high)


def hinted(group, rest):
    return any(hint in rest.lower() for hint in GROUP_HINTS.get(group, ()))


def sheets_in(folder, pinned=None):
    found = []
    for path in folder.iterdir():
        match = SHEET.match(path.name) if path.is_file() else None
        if match:
            found.append((path, match.group(1).lower(), match.group(2)))
    kept = [item for item in found if not has_look(item[2], ALT_LOOK)] or found
    return sorted(
        kept,
        key=lambda item: (
            item[0].name != pinned,
            is_mode(item[2]),
            source_rank(item[1]),
            off_grid(item[0], item[1]),
            not hinted(folder.parent.name, item[2]),
            not has_look(item[2], PREFERRED_LOOK),
            item[0].name.lower(),
        ),
    )


def sheet_cells(sheet, label, column=0):
    width, height = sheet.width // trainer.COLS, sheet.height // len(trainer.FACINGS)
    if width < 8 or height < 8 or max(sheet.size) > 4096:
        raise ValueError(f"trainer sheet {label}: unusable size {sheet.size}")
    return {facing: sheet.crop((column * width, row * height, (column + 1) * width, (row + 1) * height)) for row, facing in enumerate(FACING_NAMES)}


def complete(cells, label):
    drawn = {facing: cell for facing, cell in cells.items() if cell.getchannel("A").getbbox() is not None}
    if not drawn:
        raise ValueError(f"trainer sheet {label}: empty")
    filled = {}
    for facing in cells:
        if facing in drawn:
            filled[facing] = drawn[facing]
            continue
        source = next(name for name in FALLBACKS[facing] if name in drawn)
        sideways = {facing, source} == {"left", "right"}
        filled[facing] = ImageOps.mirror(drawn[source]) if sideways else drawn[source]
    return filled


def window_of(cells):
    boxes = [cell.getchannel("A").getbbox() for cell in cells.values()]
    centre = next(iter(cells.values())).width // 2
    half = max(max(centre - box[0], box[2] - centre) for box in boxes)
    return centre - half, min(box[1] for box in boxes), centre + half, max(box[3] for box in boxes) + FEET_MARGIN


def stand_height(sheet, label):
    window = window_of(complete(sheet_cells(sheet, label), label))
    return window[3] - window[1] - FEET_MARGIN


def stand_scale(height):
    return min(range(1, MAX_SCALE + 1), key=lambda factor: abs(math.log(factor * height / REFERENCE_HEIGHT)))


def walk_panel(sheet):
    cell = sheet.height // len(trainer.FACINGS)
    spans = dsrip.runs_of(opaque_mask(sheet).getprojection()[0])
    if len(spans) != 2 or spans[0][1] > cell or spans[1][1] - spans[1][0] <= cell:
        return sheet
    panel = sheet.crop((0, 0, cell, sheet.height))
    walking = Image.new("RGBA", (cell * trainer.COLS, sheet.height))
    for column in range(trainer.COLS):
        walking.paste(panel, (column * cell, 0))
    return walking


def prepared(sheet, label="sheet", factor=None):
    walking = dsrip.convert(sheet)
    if walking is None:
        walking = walk_panel(sheetkey.key(sheet)[0])
    return scaled(walking, factor or stand_scale(stand_height(walking, label)))


def build_walker(sheet, label, directory):
    cells = complete(sheet_cells(sheet, label), label)
    window = window_of(cells)
    images = {direction: scaled(cells[FACING_NAMES[row]].crop(window), 2) for direction, row in trainer.ROW_OF_DIRECTION.items()}
    return trainer.place(images, directory)


def import_walker(folder, directory, pinned=None):
    for path, source, _ in sheets_in(folder, pinned):
        try:
            placed = build_walker(prepared(read_rgba(path), path.name), path.name, directory)
        except ValueError as error:
            print(f"warning: {error}", file=sys.stderr)
            continue
        return {"game": source, "walker": True, **placed}
    return None


def opaque_mask(art):
    return art.getchannel("A").point(lambda value: 255 if value > ALPHA_FLOOR else 0)


def trimmed(art, label="art"):
    box = opaque_mask(art).getbbox()
    if box is None:
        raise ValueError(f"portrait {label}: empty")
    return art.crop(box)


def fraction_box(art, fractions):
    left, top, right, bottom = fractions
    return round(left * art.width), round(top * art.height), round(right * art.width), round(bottom * art.height)


def band_box(art, ident):
    fractions = BUST_CROPS.get(ident)
    if fractions:
        return fraction_box(art, fractions)
    return 0, 0, art.width, max(1, round(art.height * BUST_HEIGHT))


def cut_sides(art, box):
    left, top, right, bottom = box
    mask = opaque_mask(art)
    cuts_left = left > 0 and mask.crop((left - 1, top, left, bottom)).getbbox() is not None
    cuts_right = right < art.width and mask.crop((right, top, right + 1, bottom)).getbbox() is not None
    return cuts_left, cuts_right


def column_fill(mask):
    return list(mask.resize((mask.width, 1), Image.BOX).getdata())


def densest_start(fill, left, right, width):
    window = sum(fill[left : left + width])
    best, at = window, left
    for start in range(left + 1, right - width + 1):
        window += fill[start + width - 1] - fill[start - 1]
        if window > best:
            best, at = window, start
    return at


def slim_range(band):
    fill = column_fill(opaque_mask(band))
    limit = round(MAX_ASPECT * band.height)
    sparse = SPARSE_COLUMN * 255
    left, right = 0, band.width
    while right - left > limit:
        edges = ((fill[left], left, 0), (fill[right - 1], band.width - right, 1))
        edge, _, side = min(edges)
        if edge >= sparse:
            break
        if side == 0:
            left += 1
        else:
            right -= 1
    if right - left > limit:
        left = densest_start(fill, left, right, limit)
        right = left + limit
    return left, right


def bust_of(art, ident, label="art"):
    box = band_box(art, ident)
    cuts = cut_sides(art, box)
    band = trimmed(art.crop(box), label)
    left, right = slim_range(band)
    sides = (cuts[0] or left > 0, cuts[1] or right < band.width)
    return band.crop((left, 0, right, band.height)), sides


def faded(image, sides):
    if not any(sides):
        return image
    ramp = max(1, round(image.width * FADE_SHARE))
    row = [255] * image.width
    for step in range(ramp):
        value = round(255 * (step + 0.5) / ramp)
        if sides[0]:
            row[step] = min(row[step], value)
        if sides[1]:
            row[image.width - 1 - step] = min(row[image.width - 1 - step], value)
    mask = Image.frombytes("L", (image.width, 1), bytes(row)).resize(image.size)
    result = image.copy()
    result.putalpha(ImageChops.multiply(image.getchannel("A"), mask))
    return result


def portrait_image(path, ident=None):
    bust, sides = bust_of(trimmed(read_rgba(path), path.name), ident, path.name)
    fit = min(PORTRAIT_ZOOM, PORTRAIT_FIT[0] / bust.width, PORTRAIT_FIT[1] / bust.height)
    logical = (max(1, round(bust.width * fit)), max(1, round(bust.height * fit)))
    density = min(DENSITY, bust.width / logical[0])
    size = (max(1, round(logical[0] * density)), max(1, round(logical[1] * density)))
    image = bust if size == bust.size else bust.resize(size, Image.LANCZOS)
    quantized = image.quantize(colors=PORTRAIT_COLOURS, method=Image.Quantize.FASTOCTREE).convert("RGBA")
    return faded(quantized, sides), list(logical)


def portrait_of(chosen, folder, ident):
    if chosen is not None and chosen.art is not None:
        return portrait_image(chosen.art, ident)
    return portrait_image(folder / f"{folder.name}.png", ident)


def read_override_sheet(chosen, ident=None):
    return prepared(read_rgba(chosen.sheet), chosen.sheet.name, STAND_SCALES.get(ident))


def walker_of(chosen, folder, directory, ident):
    if chosen is not None and chosen.sheet is not None:
        placed = build_walker(read_override_sheet(chosen, ident), chosen.sheet.name, directory)
        return {"game": "custom", "walker": True, **placed}
    if chosen is not None and chosen.default_walker:
        return None
    return import_walker(folder, directory, SHEET_PICKS.get(ident))


def debut_of(ident):
    found = debut.DEBUT.get(ident)
    if found is None:
        print(f"warning: no debut game for {ident}", file=sys.stderr)
    return found


def import_trainer(group, folder, label, out):
    name, region = describe(group, label)
    ident = trainer_id(group, label)
    directory = out / "trainer" / ident
    chosen = trainer_overrides.find(ident)
    image, size = portrait_of(chosen, folder, ident)
    write_bytes(directory / PORTRAIT, png_bytes(image))
    walker = walker_of(chosen, folder, directory, ident) or {"game": None, "walker": False}
    return {"group": group, "name": name, "region": region, **walker, "debut": debut_of(ident), "portrait": size}


def folders_of(source, group):
    found = []
    for home in GROUPS:
        root = source / home
        for path in root.iterdir() if root.is_dir() else []:
            placed = PLACEMENT.get((home, path.name), (home, path.name))
            if path.is_dir() and placed is not None and placed[0] == group:
                found.append((path, placed[1]))
    if group in BY_FOLDER:
        return sorted(found, key=lambda item: item[1].lower())
    return sorted(found, key=lambda item: describe(group, item[1])[0].lower())


def import_all(source, out):
    index = {}
    for group in GROUPS:
        for folder, label in folders_of(source, group):
            ident = trainer_id(group, label)
            if ident in index:
                raise ValueError(f"trainer id {ident} is used twice")
            try:
                index[ident] = import_trainer(group, folder, label, out)
            except (ValueError, OSError) as error:
                print(f"warning: {folder.parent.name}/{folder.name} skipped: {error}", file=sys.stderr)
    for stale in sorted((out / "trainer").glob("*")) if (out / "trainer").is_dir() else []:
        if stale.name not in index:
            shutil.rmtree(stale, ignore_errors=True)
    write_bytes(out / INDEX, (json.dumps(index, separators=(",", ":")) + "\n").encode("utf-8"))
    return index


def read_index(cache):
    path = cache / INDEX
    if not path.is_file():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def stage(sprites, cache=CACHE):
    index = read_index(cache)
    if index:
        link_tree(cache / "trainer", sprites / "trainer")
    return index


def replace_file(source, destination):
    destination.parent.mkdir(parents=True, exist_ok=True)
    temp = destination.with_name(destination.name + ".part")
    shutil.copy2(source, temp)
    os.replace(temp, destination)


def patch_manifest(path, index):
    previous = json.loads(path.read_text(encoding="utf-8"))
    manifest = json.loads(json.dumps(previous))
    manifest["trainer"]["roster"] = index
    manifest["trainer"]["aliases"] = ALIASES
    manifest["trainer"]["games"] = list(debut.GAMES)
    return gait.write_manifest(path, gait.carry_walks(manifest, previous))


def install(cache, mod):
    index = read_index(cache)
    if not index:
        raise ValueError(f"no roster at {cache}")
    for source in sorted((cache / "trainer").rglob("*")):
        destination = mod / "assets" / "sprites" / source.relative_to(cache)
        if source.is_file() and not same_file(source, destination):
            replace_file(source, destination)
    patch_manifest(mod / "assets" / "sprites" / "manifest.json", index)
    return index


def parse_args():
    parser = argparse.ArgumentParser(description="Import the scraped trainer roster and install it into the mod")
    parser.add_argument("action", choices=("import", "install"))
    parser.add_argument("--source", type=Path, default=SOURCE)
    parser.add_argument("--cache", type=Path, default=CACHE)
    parser.add_argument("--mod", type=Path, default=MOD)
    return parser.parse_args()


def summary(index):
    lines = []
    for group in GROUPS:
        members = [entry for entry in index.values() if entry["group"] == group]
        lines.append(f"{group}: {len(members)} imported, {sum(entry['walker'] for entry in members)} with a walker")
    return lines


def main():
    args = parse_args()
    if args.action == "import":
        index = import_all(args.source, args.cache)
    else:
        index = install(args.cache, args.mod)
    print(*summary(index), sep="\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
