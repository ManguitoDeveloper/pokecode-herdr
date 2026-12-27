import argparse
import json
import sys
import time
import urllib.request
from pathlib import Path

TOOLS = Path(__file__).resolve().parents[1]
MOD = TOOLS.parent
sys.path.insert(0, str(TOOLS / "sprites"))

from PIL import Image

from common import STATE, png_bytes, write_bytes

DOWNLOADS = STATE / "portraits" / "pokesurvivor"
OUT = MOD / "assets" / "ui" / "portraits"
INDEX = MOD / "shared" / "lib" / "roster" / "portraits" / "portraits.data.js"
SPRITES = MOD / "assets" / "sprites"
SOURCE_URL = "https://pokesurvivor.com/assets/tienda/fotos-perfil/{dex}/normal.png"
SIGNATURE = b"\x89PNG\r\n\x1a\n"
SOURCE_SIZE = (40, 40)
TILE = 80
DELAY = 0.4

PALETTES = {
    "night": {"fill": (26, 30, 48, 255), "border": (192, 202, 245, 110)},
    "cream": {"fill": (246, 241, 227, 255), "border": (20, 43, 97, 255)},
}
CORNER = (
    "......##",
    "......##",
    "....##oo",
    "....##oo",
    "..##oooo",
    "..##oooo",
    "..oooooo",
    "..oooooo",
)
WIDE = 1.4
BARE = "bare"


def cell(x, y, size):
    edge_x = min(x, size - 1 - x)
    edge_y = min(y, size - 1 - y)
    if edge_x < len(CORNER) and edge_y < len(CORNER):
        return CORNER[edge_y][edge_x]
    if edge_x < 2 or edge_y < 2:
        return "#"
    return "o"


def frame(art, mode):
    palette = PALETTES[mode]
    size = art.width
    out = Image.new("RGBA", (size, size), palette["fill"])
    out.alpha_composite(art.convert("RGBA"))
    pixels = out.load()
    for y in range(size):
        for x in range(size):
            kind = cell(x, y, size)
            if kind == "#":
                pixels[x, y] = palette["border"]
            elif kind == ".":
                pixels[x, y] = (0, 0, 0, 0)
    return out


def pokemon_art(source):
    return source.convert("RGBA").resize((TILE, TILE), Image.NEAREST)


def trainer_art(source):
    art = source.convert("RGBA")
    box = art.getbbox()
    if box is None:
        raise ValueError("blank art")
    art = art.crop(box)
    width, height = art.size
    canvas = Image.new("RGBA", (TILE, TILE), (0, 0, 0, 0))
    if width / height > WIDE:
        fitted = art.resize((TILE, max(1, round(TILE * height / width))), Image.LANCZOS)
        canvas.alpha_composite(fitted, (0, TILE - fitted.height))
        return canvas
    side = min(width, height)
    square = art.crop(((width - side) // 2, 0, (width - side) // 2 + side, side))
    return square.resize((TILE, TILE), Image.LANCZOS)


def tile_name(name, mode):
    return f"{name}-{mode}@2x.png"


def problem(path):
    try:
        data = path.read_bytes()
        if data[:8] != SIGNATURE:
            return f"{path.name}: not a PNG"
        with Image.open(path) as image:
            image.load()
            if image.format != "PNG" or image.size != SOURCE_SIZE:
                return f"{path.name}: expected a {SOURCE_SIZE[0]}x{SOURCE_SIZE[1]} PNG, got {image.format} {image.size}"
            if image.convert("RGBA").getbbox() is None:
                return f"{path.name}: blank art"
    except (OSError, ValueError) as error:
        return f"{path.name}: {error}"
    return None


def check(folder, dex_ids):
    found = [problem(folder / f"{dex}.png") for dex in dex_ids]
    return [line for line in found if line is not None]


def fetch(dex_ids, folder=DOWNLOADS, opener=urllib.request.urlopen, pause=time.sleep):
    folder.mkdir(parents=True, exist_ok=True)
    written = []
    for dex in dex_ids:
        with opener(SOURCE_URL.format(dex=int(dex)), timeout=30) as reply:
            data = reply.read()
        target = folder / f"{dex}.png"
        write_bytes(target, data)
        written.append(target)
        pause(DELAY)
    return written


def write_tiles(out, kind, name, art):
    tiles = {mode: frame(art, mode) for mode in PALETTES}
    tiles[BARE] = art.convert("RGBA")
    written = []
    for mode, tile in tiles.items():
        target = out / kind / tile_name(name, mode)
        write_bytes(target, png_bytes(tile))
        written.append(target)
    return written


def build_pokemon(dex_ids, out=OUT, folder=DOWNLOADS):
    written = []
    for dex in dex_ids:
        with Image.open(folder / f"{dex}.png") as source:
            written += write_tiles(out, "pokemon", dex, pokemon_art(source))
    return written


def build_trainers(trainer_ids, out=OUT, folder=SPRITES / "trainer"):
    written = []
    for name in trainer_ids:
        with Image.open(folder / name / "portrait.png") as source:
            written += write_tiles(out, "trainer", name, trainer_art(source))
    return written


def roster_species(config, team, manifest):
    roster = config["teams"]["claude"]
    wanted = {entry["species"] for entry in [roster["unknown"], *roster["kinds"].values()]}
    by_key = {item["key"]: dex for dex, item in manifest["species"].items() if not item.get("form") and not item.get("shiny")}
    ids = {by_key[key] for key in wanted if key in by_key}
    ids.update(dex for dex in team.get("species", {}).values() if dex in manifest["species"])
    return sorted(ids)


def trainer_ids(manifest, folder=SPRITES / "trainer"):
    return sorted(name for name in manifest["trainer"]["roster"] if (folder / name / "portrait.png").is_file())


def index_source(pokemon, trainers):
    def block(label, names):
        return f"export const {label} = Object.freeze(new Set([\n" + "".join(f'  "{name}",\n' for name in names) + "]));\n"

    return block("POKEMON_PORTRAITS", sorted(pokemon)) + "\n" + block("TRAINER_PORTRAITS", sorted(trainers))


def listed(out, kind):
    suffix = "-night@2x.png"
    return sorted(path.name[: -len(suffix)] for path in (out / kind).glob(f"*{suffix}"))


def write_index(out=OUT, path=INDEX):
    write_bytes(path, index_source(listed(out, "pokemon"), listed(out, "trainer")).encode("utf-8"))
    return path


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("step", choices=("fetch", "build"))
    parser.add_argument("--dex", nargs="*", help="four-digit dex numbers; default is the roster")
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--src", type=Path, default=DOWNLOADS)
    parser.add_argument("--team", type=Path, default=MOD / ".team.json")
    parser.add_argument("--sprites", type=Path, default=SPRITES)
    parser.add_argument("--index", type=Path, default=INDEX)
    parser.add_argument("--config", type=Path, default=MOD / "config.json")
    args = parser.parse_args()
    manifest = read_json(args.sprites / "manifest.json")
    team = read_json(args.team) if args.team.is_file() else {}
    dex_ids = args.dex or roster_species(read_json(args.config), team, manifest)
    if args.step == "fetch":
        for target in fetch(dex_ids, args.src):
            print(target)
        return
    problems = check(args.src, dex_ids)
    if problems:
        raise SystemExit("\n".join(problems))
    trainers = args.sprites / "trainer"
    for target in build_pokemon(dex_ids, args.out, args.src) + build_trainers(trainer_ids(manifest, trainers), args.out, trainers):
        print(target)
    print(write_index(args.out, args.index))


if __name__ == "__main__":
    main()
