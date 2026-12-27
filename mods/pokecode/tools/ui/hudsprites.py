import argparse
import json
import re
import sys
from pathlib import Path

from PIL import Image

TOOLS = Path(__file__).resolve().parents[1]
MOD = TOOLS.parent
sys.path.insert(0, str(TOOLS / "sprites"))

from common import png_bytes, write_bytes

OUT = MOD / "assets" / "ui" / "hud"
CONFIG = MOD / "pokecode.json"
MODES = ("dark", "light")
DENSITY = 2
PAD = 4
RING = 2
SUPER = 4
TILT = 8
SOURCES = {
    "team": ("assets/ui/icons/team@half.png", 1),
    "map": ("assets/ui/icons/map@half.png", 1),
    "trainer": ("assets/ui/icons/trainer@half.png", 1),
    "camp": ("assets/ui/icons/camp@half.png", 1),
    "home": ("assets/ui/icons/home@half.png", 1),
    "files": ("assets/ui/icons/files@half.png", 1),
    "changes": ("assets/ui/icons/changes@half.png", 1),
    "gallery": ("assets/ui/icons/gallery@half.png", 1),
    "prs": ("assets/ui/icons/prs@half.png", 1),
    "containers": ("assets/ui/icons/containers@half.png", 1),
}
APPENDED = {"menu": ("assets/ui/icons/menu@half.png", 1), "chat": ("assets/ui/icons/chat@half.png", 1)}
ART = {**SOURCES, **APPENDED}
GLYPHS = {"sun": ("assets/ui/glyphs/sun.svg", 1.5), "moon": ("assets/ui/glyphs/moon.svg", 1.5)}
ORDER = [*SOURCES, *GLYPHS, *APPENDED]
CELL = re.compile(r'<rect x="(\d+)" y="(\d+)" width="1" height="1"')
SIZE = re.compile(r'viewBox="0 0 (\d+) (\d+)"')


def rgba(color):
    value = color.lstrip("#")
    parts = [int(value[at : at + 2], 16) for at in range(0, len(value), 2)]
    if len(parts) == 3:
        parts.append(255)
    return tuple(parts)


def tokens(config=CONFIG):
    return json.loads(Path(config).read_text())["look"]["chrome"]["tokens"]


def tilt_of(role):
    if ORDER.index(role) % 2 == 0:
        return -TILT
    return TILT


def glyph_art(path, color):
    text = Path(path).read_text()
    width, height = (int(value) for value in SIZE.search(text).groups())
    art = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    for x, y in CELL.findall(text):
        art.putpixel((int(x), int(y)), color)
    return art


def ring_of(mask):
    grown = mask
    for _ in range(RING):
        step = grown.copy()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            shifted = Image.new("L", grown.size, 0)
            shifted.paste(grown, (dx, dy))
            step = Image.composite(Image.new("L", grown.size, 255), step, shifted)
        grown = step
    return grown


def baked(art, scale, halo):
    factor = round(scale * DENSITY)
    big = art.resize((art.width * factor, art.height * factor), Image.NEAREST)
    pad = PAD * DENSITY
    page = Image.new("RGBA", (big.width + 2 * pad, big.height + 2 * pad), (0, 0, 0, 0))
    page.paste(big, (pad, pad))
    mask = page.getchannel("A").point(lambda value: 255 if value >= 128 else 0)
    page.paste(Image.new("RGBA", page.size, halo), (0, 0), ring_of(mask))
    page.alpha_composite(big, (pad, pad))
    return page


def tilted(page, degrees):
    big = page.resize((page.width * SUPER, page.height * SUPER), Image.NEAREST)
    turned = big.rotate(degrees, resample=Image.NEAREST, expand=False)
    return turned.resize(page.size, Image.BOX)


def art_of(role, color, mod=MOD):
    if role in GLYPHS:
        path, scale = GLYPHS[role]
        return glyph_art(Path(mod) / path, color), scale
    path, scale = ART[role]
    return Image.open(Path(mod) / path).convert("RGBA"), scale


def build(out=OUT, config=CONFIG, mod=MOD):
    palette = tokens(config)
    written = []
    for mode in MODES:
        table = palette[mode]
        for role in ORDER:
            glyph = role in GLYPHS
            art, scale = art_of(role, rgba(table["t1"]), mod)
            halo = rgba(table["onAccent"]) if glyph else rgba(table["halo"])
            page = baked(art, scale, halo)
            for name, image in ((role, page), (f"{role}-tilt", tilted(page, tilt_of(role)))):
                target = Path(out) / mode / f"{name}.png"
                write_bytes(target, png_bytes(image))
                written.append(target)
    return written


def check(config=CONFIG, mod=MOD):
    problems = []
    palette = tokens(config)
    for mode in MODES:
        for name in ("t1", "onAccent", "halo"):
            if name not in palette.get(mode, {}):
                problems.append(f"hudsprites.{mode}.{name}: no such token")
    for role in ORDER:
        path = Path(mod) / (GLYPHS.get(role) or ART[role])[0]
        if not path.is_file():
            problems.append(f"hudsprites.{role}: {path} is missing")
    return problems


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--mod", type=Path, default=MOD)
    args = parser.parse_args()
    config = CONFIG
    problems = check(config, args.mod)
    if problems:
        raise SystemExit("\n".join(problems))
    for target in build(args.out, config, args.mod):
        print(target)


if __name__ == "__main__":
    main()
