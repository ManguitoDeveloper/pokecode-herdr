from pathlib import Path

from PIL import Image, ImageChops

import essentials

MOD = Path(__file__).resolve().parents[2]
OUT = MOD / "assets" / "ui" / "windowskin" / "speech"
MANIFEST = MOD / "shared" / "theme" / "speech-frames.data.js"
LONG = 640
HALF = 2
NOISE = 0.02
SOLID = 200
LOW_CHANNEL = 0.03928
PIECES = ("tl", "t", "tr", "l", "r", "bl", "b", "br")
DARK_INK = "#000000"
LIGHT_INK = "#ffffff"
WEIGHTS = (0.2126, 0.7152, 0.0722)


class SpeechError(Exception):
    pass


def halved(image):
    if image.width % HALF or image.height % HALF:
        raise SpeechError(f"the skin is {image.width}x{image.height}, not drawn at 2x")
    small = image.resize((image.width // HALF, image.height // HALF), Image.NEAREST)
    differing = ImageChops.difference(small.resize(image.size, Image.NEAREST), image).convert("L").point(lambda value: 255 if value else 0)
    if differing.histogram()[255] > NOISE * image.width * image.height:
        raise SpeechError("the skin is not drawn at 2x")
    return small


def art_box(image):
    box = image.getchannel("A").getbbox()
    if box is None:
        raise SpeechError("the skin is empty")
    return box


def clipped(rect, box):
    x, y, w, h = rect
    left, top, right, bottom = box
    x0, y0 = max(x, left), max(y, top)
    x1, y1 = min(x + w, right), min(y + h, bottom)
    return (x0, y0, max(0, x1 - x0), max(0, y1 - y0))


def tiled(tile, across):
    if across:
        out = Image.new("RGBA", (LONG, tile.height))
        for left in range(0, LONG, tile.width):
            out.paste(tile, (left, 0))
        return out
    out = Image.new("RGBA", (tile.width, LONG))
    for top in range(0, LONG, tile.height):
        out.paste(tile, (0, top))
    return out


def linear(channel):
    unit = channel / 255
    if unit <= LOW_CHANNEL:
        return unit / 12.92
    return ((unit + 0.055) / 1.055) ** 2.4


def luminance(color):
    return sum(linear(channel) * weight for channel, weight in zip(color[:3], WEIGHTS))


def hex_of(color):
    return "#{:02x}{:02x}{:02x}".format(*color[:3])


def ink_for(color):
    light = luminance(color) + 0.05
    if 1.05 / light > light / 0.05:
        return LIGHT_INK
    return DARK_INK


def body_colour(image, body):
    colours = set(essentials.cropped(image, body).getdata())
    if len(colours) != 1:
        raise SpeechError("the body of the skin is not one colour")
    colour = colours.pop()
    if colour[3] < SOLID:
        raise SpeechError("the body of the skin is see-through")
    return colour


def essentials_parts(image):
    try:
        parts = essentials.parts_of(*image.size, HALF)
    except essentials.RuleError as error:
        raise SpeechError(str(error)) from error
    box = art_box(image)
    cut = {name: clipped(rect, box) for name, rect in parts.items()}
    if cut["body"] != parts["body"]:
        raise SpeechError("the art does not cover the body of the skin")
    empty = [name for name in PIECES if 0 in cut[name][2:]]
    if empty:
        raise SpeechError(f"the {empty[0]} piece of the skin is empty")
    return cut


def speech_pieces(skin):
    image = halved(skin.convert("RGBA"))
    cut = essentials_parts(image)
    pieces = {name: essentials.cropped(image, cut[name]) for name in PIECES}
    for name in ("t", "b"):
        pieces[name] = tiled(pieces[name], True)
    for name in ("l", "r"):
        pieces[name] = tiled(pieces[name], False)
    fill = body_colour(image, cut["body"])
    edge = essentials.edges_of(cut)
    meta = {
        "edge": edge,
        "corner": {name: [cut[name][2], cut[name][3]] for name in ("tl", "tr", "bl", "br")},
        "fill": hex_of(fill),
        "ink": ink_for(fill),
    }
    return pieces, meta


def corner_text(corner):
    parts = ", ".join(f"{name}: [{corner[name][0]}, {corner[name][1]}]" for name in ("tl", "tr", "bl", "br"))
    return f"{{ {parts} }}"


def manifest_row(skin, meta):
    edge = meta["edge"]
    sides = ", ".join(f"{side}: {edge[side]}" for side in ("top", "right", "bottom", "left"))
    return (
        f'  {{ id: "{skin.key}", label: "{skin.label}", group: "{skin.group}", edge: {{ {sides} }}, '
        f'corner: {corner_text(meta["corner"])}, fill: "{meta["fill"]}", ink: "{meta["ink"]}" }},'
    )


def manifest_text(entries):
    body = "\n".join(manifest_row(skin, meta) for skin, meta in entries)
    return f"export const SPEECH_FRAMES = Object.freeze([\n{body}\n]);\n"


def write_pieces(pieces, folder):
    folder.mkdir(parents=True, exist_ok=True)
    for name in PIECES:
        pieces[name].save(folder / f"{name}.png", optimize=True)


def build(skins, out, manifest):
    entries = []
    skipped = []
    for skin in skins:
        try:
            pieces, meta = speech_pieces(Image.open(skin.path))
        except SpeechError as error:
            skipped.append((skin, str(error)))
            continue
        write_pieces(pieces, out / skin.key)
        entries.append((skin, meta))
    manifest.write_text(manifest_text(entries))
    return entries, skipped
