from collections import deque
from pathlib import Path

from PIL import Image, ImageChops

import essentials

MOD = Path(__file__).resolve().parents[2]
OUT = MOD / "assets" / "ui" / "windowskin" / "frames"
MANIFEST = MOD / "shared" / "theme" / "frames.data.js"
SHEET = 48
CORNER = essentials.body_of(SHEET, SHEET)[0] // 2
SHEET_BORDER = 64
SHEET_CORNER = 16
SHEET_ORIGIN = {"sheet-128": 128, "sheet-64": 64}
LONG = 640
PIECES = ("tl", "t", "tr", "l", "r", "bl", "b", "br")
BUSY = ("15", "20", "25", "iberia-azul")
CLEAR = (0, 0, 0, 0)


class FrameError(Exception):
    pass


def halved(image):
    if image.size != (SHEET, SHEET):
        raise FrameError(f"the skin is {image.width}x{image.height}, not {SHEET}x{SHEET}")
    small = image.resize((SHEET // 2, SHEET // 2), Image.NEAREST)
    if ImageChops.difference(small.resize(image.size, Image.NEAREST), image).getbbox(alpha_only=False) is not None:
        raise FrameError("the skin is not drawn at 2x")
    return small


def clear_inside(image):
    out = image.copy()
    pixels = out.load()
    width, height = out.size
    start = (width // 2, height // 2)
    fill = pixels[start]
    queue = deque([start])
    seen = {start}
    while queue:
        x, y = queue.popleft()
        pixels[x, y] = CLEAR
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < width and 0 <= ny < height and (nx, ny) not in seen and pixels[nx, ny] == fill:
                seen.add((nx, ny))
                queue.append((nx, ny))
    return out


def reach(pixels, points):
    for depth, (x, y) in enumerate(points):
        if pixels[x, y][3] > 0:
            return len(points) - depth
    return 0


def thickness(image, corner=CORNER):
    pixels = image.load()
    width, height = image.size
    middle = range(corner, width - corner)
    return {
        "top": max(reach(pixels, [(x, y) for y in range(0, corner)][::-1]) for x in middle),
        "bottom": max(reach(pixels, [(x, y) for y in range(height - corner, height)]) for x in middle),
        "left": max(reach(pixels, [(x, y) for x in range(0, corner)][::-1]) for y in middle),
        "right": max(reach(pixels, [(x, y) for x in range(width - corner, width)]) for y in middle),
    }


def repeated(tile, across):
    size = tile.size
    if across:
        out = Image.new("RGBA", (LONG, size[1]), CLEAR)
        for left in range(0, LONG, size[0]):
            out.paste(tile, (left, 0))
        return out
    out = Image.new("RGBA", (size[0], LONG), CLEAR)
    for top in range(0, LONG, size[1]):
        out.paste(tile, (0, top))
    return out


def frame_pieces(image, corner=CORNER):
    edge = thickness(image, corner)
    size = image.width
    far = size - corner
    pieces = {
        "tl": image.crop((0, 0, corner, corner)),
        "tr": image.crop((far, 0, size, corner)),
        "bl": image.crop((0, far, corner, size)),
        "br": image.crop((far, far, size, size)),
    }
    spans = {
        "t": (corner, 0, far, edge["top"], True),
        "b": (corner, size - edge["bottom"], far, size, True),
        "l": (0, corner, edge["left"], far, False),
        "r": (size - edge["right"], corner, size, far, False),
    }
    for name, (left, top, right, bottom, across) in spans.items():
        if right <= left or bottom <= top:
            raise FrameError(f"the {name} edge is empty")
        pieces[name] = repeated(image.crop((left, top, right, bottom)), across)
    return pieces, edge


def square_pieces(skin):
    return frame_pieces(clear_inside(halved(skin.convert("RGBA"))))


def sheet_pieces(skin, origin):
    border = skin.convert("RGBA").crop((origin, 0, origin + SHEET_BORDER, SHEET_BORDER))
    return frame_pieces(clear_inside(border), SHEET_CORNER)


def cut(skin):
    image = Image.open(skin.path)
    if skin.shape == "square":
        pieces, edge = square_pieces(image)
        return pieces, edge, CORNER
    pieces, edge = sheet_pieces(image, SHEET_ORIGIN[skin.shape])
    return pieces, edge, SHEET_CORNER


def corner_text(corner):
    return ", ".join(f"{name}: [{corner}, {corner}]" for name in ("tl", "tr", "bl", "br"))


def manifest_row(skin, edge, corner):
    sides = ", ".join(f"{side}: {edge[side]}" for side in ("top", "right", "bottom", "left"))
    busy = "true" if skin.key in BUSY else "false"
    return f'  {{ id: "{skin.key}", label: "{skin.label}", group: "{skin.group}", edge: {{ {sides} }}, corner: {{ {corner_text(corner)} }}, busy: {busy} }},'


def manifest_text(entries):
    body = "\n".join(manifest_row(skin, edge, corner) for skin, edge, corner in entries)
    return f"export const FRAMES = Object.freeze([\n{body}\n]);\n"


def build(skins, out, manifest):
    entries = []
    skipped = []
    for skin in skins:
        try:
            pieces, edge, corner = cut(skin)
        except FrameError as error:
            skipped.append((skin, str(error)))
            continue
        folder = out / skin.key
        folder.mkdir(parents=True, exist_ok=True)
        for name in PIECES:
            pieces[name].save(folder / f"{name}.png", optimize=True)
        entries.append((skin, edge, corner))
    manifest.write_text(manifest_text(entries))
    return entries, skipped
