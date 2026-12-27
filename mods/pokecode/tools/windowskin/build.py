import argparse
from pathlib import Path

from PIL import Image, ImageChops

MOD = Path(__file__).resolve().parents[2]
STATE = Path.home() / ".local" / "state" / "pokecode"
SOURCE = STATE / "iberia" / "windowskins"
OUT = MOD / "assets" / "ui" / "windowskin"
ART_SCALE = 2
LONG = 640
FILL = (248, 248, 248, 255)
SKINS = {
    "working": {"file": "speech hgss 6.png", "corner": 10, "reach": 4},
    "done": {"file": "speech hgss 4.png", "corner": 10, "reach": 4},
}
PIECES = ("tl", "t", "tr", "l", "r", "bl", "b", "br")


class SkinError(Exception):
    pass


def trimmed(image):
    box = image.getchannel("A").getbbox()
    if box is None:
        raise SkinError("the skin is empty")
    return image.crop(box)


def reduced(image, factor):
    if factor == 1:
        return image
    small = image.resize((image.width // factor, image.height // factor), Image.NEAREST)
    if ImageChops.difference(small.resize(image.size, Image.NEAREST), image).getbbox(alpha_only=False) is not None:
        raise SkinError(f"the skin is not drawn at {factor}x")
    return small


def boxes(width, height, corner, reach):
    c = corner
    return {
        "tl": (0, 0, c, c),
        "t": (c, 0, c + 1, c),
        "tr": (width - c, 0, width, c),
        "l": (0, c, c, c + 1),
        "r": (width - c, c, width, c + 1),
        "bl": (0, height - c - reach, c, height),
        "b": (c, height - c, c + 1, height),
        "br": (width - c, height - c - reach, width, height),
    }


def bands(width, height, corner, reach):
    c = corner
    return {
        "t": (c, 0, width - c, c),
        "b": (c, height - c, width - c, height),
        "l": (0, c, c, height - c - reach),
        "r": (width - c, c, width, height - c - reach),
    }


def check_uniform(image, corner, reach):
    width, height = image.size
    if width <= corner * 2 or height <= corner * 2 + reach:
        raise SkinError("the corners cover the whole skin")
    for name, box in bands(width, height, corner, reach).items():
        band = image.crop(box)
        seed_box = (box[0], box[1], box[0] + 1, box[3]) if name in ("t", "b") else (box[0], box[1], box[2], box[1] + 1)
        seed = image.crop(seed_box)
        if ImageChops.difference(seed.resize(band.size, Image.NEAREST), band).getbbox(alpha_only=False) is not None:
            raise SkinError(f"the {name} edge is not uniform")


def frame_pieces(skin, corner, reach, factor):
    image = reduced(trimmed(skin.convert("RGBA")), factor)
    check_uniform(image, corner, reach)
    pieces = {name: image.crop(box) for name, box in boxes(*image.size, corner, reach).items()}
    for name in ("t", "b"):
        pieces[name] = pieces[name].resize((LONG, corner), Image.NEAREST)
    for name in ("l", "r"):
        pieces[name] = pieces[name].resize((corner, LONG), Image.NEAREST)
    return pieces


def compose(pieces, fill, width, height):
    out = Image.new("RGBA", (width, height), fill)
    corner = pieces["tl"].width
    reach = pieces["bl"].height - corner
    down = height - corner * 2 - reach
    across = width - corner * 2
    far = (width - corner, height - corner)
    spots = {
        "tl": ((0, 0), None),
        "t": ((corner, 0), (across, corner)),
        "tr": ((far[0], 0), None),
        "l": ((0, corner), (corner, down)),
        "r": ((far[0], corner), (corner, down)),
        "bl": ((0, height - corner - reach), None),
        "b": ((corner, far[1]), (across, corner)),
        "br": ((far[0], height - corner - reach), None),
    }
    for name, (at, size) in spots.items():
        piece = pieces[name]
        out.paste(piece if size is None else piece.resize(size, Image.NEAREST), at)
    return out


def build(source, out, factor):
    for status, skin in SKINS.items():
        pieces = frame_pieces(Image.open(source / skin["file"]), skin["corner"] // factor, skin["reach"] // factor, factor)
        folder = out / status
        folder.mkdir(parents=True, exist_ok=True)
        for name, piece in pieces.items():
            piece.save(folder / f"{name}.png", optimize=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, default=SOURCE)
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--factor", type=int, default=1, choices=(1, 2))
    args = parser.parse_args()
    build(args.source, args.out, args.factor)


if __name__ == "__main__":
    main()
