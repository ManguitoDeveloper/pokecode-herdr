import difflib
import json

from PIL import Image

from common import png_bytes, scaled, half, write_bytes, write_png_pair

REPO = "msikma/pokesprite"
ICON = 72
ART_FACTOR = 2


def item_paths(repo):
    return sorted(set(json.loads(repo.require("data/item-map.json").read_text(encoding="utf-8")).values()))


def check_ui(repo, ui):
    problems = []
    for role, path in ui.items():
        if repo.get(f"items-outline/{path}.png") is not None:
            continue
        near = difflib.get_close_matches(path, item_paths(repo), n=3, cutoff=0.0)
        problems.append(f"icons.ui.{role}: {path} not found; closest {near}")
    return problems


def build_ui(repo, ui, out):
    for role, path in ui.items():
        image = Image.open(repo.require(f"items-outline/{path}.png")).convert("RGBA")
        write_png_pair(out / "icons", role, scaled(image, ART_FACTOR))


def box_slug(pokemon, dex, form, shiny):
    entry = pokemon.get(f"{int(dex):03d}")
    forms = (entry or {}).get("gen-8", {}).get("forms", {})
    if not entry or "$" not in forms:
        return None
    if form and form not in forms:
        return None
    slug = entry["slug"]["eng"]
    folder = "shiny" if shiny else "regular"
    return f"pokemon-gen8/{folder}/{slug}{'-' + form if form else ''}.png"


def fit(art, resample):
    box = art.getbbox()
    if box is None:
        return None
    crop = art.crop(box)
    factor = min(ART_FACTOR, ICON / crop.width, ICON / crop.height)
    size = tuple(max(2, round(side * factor)) for side in crop.size)
    canvas = Image.new("RGBA", (ICON, ICON), (0, 0, 0, 0))
    canvas.paste(crop.resize(size, resample), ((ICON - size[0]) // 2, (ICON - size[1]) // 2))
    return canvas


def box_icon(path, fallback_art):
    if path is not None:
        return fit(Image.open(path).convert("RGBA"), Image.NEAREST)
    return fit(fallback_art, Image.BOX)


def write_icon(out, image):
    write_bytes(out / "icon.png", png_bytes(image))
    write_bytes(out / "icon@half.png", png_bytes(half(image)))
