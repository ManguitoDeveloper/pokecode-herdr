import argparse
import colorsys
import importlib.util
import math
from pathlib import Path

from PIL import Image

MOD = Path(__file__).resolve().parents[2]
SOURCE = MOD / "assets" / "ui" / "windowskin" / "working"
OUT = MOD / "assets" / "ui" / "windowskin" / "blocked"
TARGET_HUE = 0.0
MIN_SATURATION = 0.3


class RecolorError(Exception):
    pass


def layout():
    spec = importlib.util.spec_from_file_location("windowskin_build", Path(__file__).with_name("build.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.PIECES


def loaded(path):
    with Image.open(path) as image:
        return image.convert("RGBA")


def hsv(colour):
    return colorsys.rgb_to_hsv(*(channel / 255 for channel in colour[:3]))


def coloured(colour):
    return colour[3] > 0 and hsv(colour)[1] >= MIN_SATURATION


def mean_hue(images):
    east = north = 0.0
    for image in images:
        for count, colour in image.getcolors(image.width * image.height):
            if coloured(colour):
                angle = hsv(colour)[0] * math.tau
                east += count * math.cos(angle)
                north += count * math.sin(angle)
    if east == 0 and north == 0:
        raise RecolorError("the skin has no coloured pixels")
    return (math.atan2(north, east) / math.tau) % 1


def shifted(colour, shift):
    if not coloured(colour):
        return colour
    hue, saturation, value = hsv(colour)
    red, green, blue = colorsys.hsv_to_rgb((hue + shift) % 1, saturation, value)
    return (round(red * 255), round(green * 255), round(blue * 255), colour[3])


def recolored(image, shift):
    table = {colour: shifted(colour, shift) for _, colour in image.getcolors(image.width * image.height)}
    out = Image.new("RGBA", image.size)
    out.putdata([table[colour] for colour in image.getdata()])
    return out


def build(source, out):
    names = layout()
    missing = [name for name in names if not (source / f"{name}.png").is_file()]
    if missing:
        raise RecolorError(f"missing pieces: {', '.join(missing)}")
    images = {name: loaded(source / f"{name}.png") for name in names}
    shift = TARGET_HUE - mean_hue(images.values())
    out.mkdir(parents=True, exist_ok=True)
    for name, image in images.items():
        recolored(image, shift).save(out / f"{name}.png", optimize=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, default=SOURCE)
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()
    build(args.source, args.out)


if __name__ == "__main__":
    main()
