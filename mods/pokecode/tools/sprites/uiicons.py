import json

from PIL import Image

import icons
from common import STATE, scaled, write_bytes, write_png_pair

FOLDERS = {"iberia": STATE / "iberia" / "icons"}
CREDITS = {
    "iberia": (
        "The interface icons come from the fan game \"Pokémon Iberia\" (v2.03), read as plain images from a local copy; its readme names no artists. "
        "Art: Nintendo; no permission stated; included as fan work, see NOTICE."
    ),
}
DEFAULT = "pokesprite"
BASE = 32
FACTOR = 2
SQUARE = (BASE, BASE)
CANVAS = {"team": None}
SIZES = "sizes.json"
OPAQUE_FROM = 250
SNAP = [255 if value >= OPAQUE_FROM else value for value in range(256)]


def source(config):
    return config.get("source", DEFAULT)


def canvas_of(role):
    return CANVAS.get(role, SQUARE)


def tile(image, canvas=SQUARE, shrink=FACTOR):
    art = image.convert("RGBA")
    if shrink > 1:
        art = art.resize((art.width // shrink, art.height // shrink), Image.NEAREST)
    art.putalpha(art.getchannel("A").point(SNAP))
    box = art.getbbox()
    if box is None:
        raise ValueError("blank art")
    crop = art.crop(box)
    if max(crop.size) > BASE:
        raise ValueError(f"art is {crop.width}x{crop.height} after shrinking; the limit is {BASE}")
    if canvas is None:
        return crop
    page = Image.new("RGBA", canvas, (0, 0, 0, 0))
    page.paste(crop, ((canvas[0] - crop.width) // 2, (canvas[1] - crop.height) // 2))
    return page


def read_tile(folder, name, canvas=SQUARE, shrink=FACTOR):
    with Image.open(folder / name) as image:
        return tile(image, canvas, shrink)


def check_local(config, folder):
    files = config.get("files", {})
    problems = [f"icons.files.{role}: no file for a role in icons.ui" for role in config["ui"] if role not in files]
    problems += [f"icons.files.{role}: not a role in icons.ui" for role in files if role not in config["ui"]]
    for role, name in files.items():
        try:
            read_tile(folder, name, canvas_of(role))
        except (OSError, ValueError) as error:
            problems.append(f"icons.files.{role}: {name}: {error}")
    return problems


def check(repo, config, folders=None):
    name = source(config)
    if name == DEFAULT:
        return icons.check_ui(repo, config["ui"])
    folder = (folders or FOLDERS).get(name)
    if folder is None:
        return [f"icons.source: {name} is not one of {[DEFAULT, *FOLDERS]}"]
    return check_local(config, folder)


def build(repo, config, out, folders=None):
    name = source(config)
    if name == DEFAULT:
        icons.build_ui(repo, config["ui"], out)
        return
    folder = (folders or FOLDERS)[name]
    arts = {role: read_tile(folder, file, canvas_of(role)) for role, file in config["files"].items()}
    for role, art in arts.items():
        write_png_pair(out / "icons", role, scaled(art, FACTOR))
    sizes = {role: list(art.size) for role, art in arts.items() if canvas_of(role) is None}
    write_bytes(out / "icons" / SIZES, (json.dumps(sizes, separators=(",", ":")) + "\n").encode("utf-8"))


def credit(config):
    return CREDITS.get(source(config))
