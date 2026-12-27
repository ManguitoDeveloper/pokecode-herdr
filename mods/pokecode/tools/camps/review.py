import argparse
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw

IBERIA_TOOLS = Path(__file__).resolve().parents[1] / "iberia"
if str(IBERIA_TOOLS) not in sys.path:
    sys.path.insert(0, str(IBERIA_TOOLS))

import merge

TILE = 32
SIDE = 620
CROP_MARGIN = 9
CROP_WIDTH = 620
SHADE = (40, 0, 90, 150)
SLASH = (255, 255, 255, 70)
RING = (255, 255, 255, 255)
OUTLINE = (255, 230, 0, 255)
DOTS = (("slots", (0, 200, 255, 255)), ("trainers", (255, 0, 255, 255)))
EXIT = (0, 255, 0, 255)
ROW_GAP = 6


def entries(field):
    payload = json.loads((Path(field) / "maps.json").read_text(encoding="utf-8"))
    return {Path(e["file"]).stem: e for e in payload["maps"] if e.get("source") in merge.MANIFESTS}


def render(field, entry):
    image = Image.open(Path(field) / entry["file"]).convert("RGBA")
    if entry.get("over"):
        image.alpha_composite(Image.open(Path(field) / entry["over"]).convert("RGBA"))
    layer = Image.new("RGBA", image.size)
    draw = ImageDraw.Draw(layer)
    for y, line in enumerate(entry["walk"]):
        for x, cell in enumerate(line):
            if cell != "1":
                draw.rectangle([x * TILE, y * TILE, (x + 1) * TILE - 1, (y + 1) * TILE - 1], fill=SHADE)
                draw.line([x * TILE, (y + 1) * TILE - 1, (x + 1) * TILE - 1, y * TILE], fill=SLASH, width=2)
    camp = entry["camp"]
    x, y, w, h = camp["rect"]
    draw.rectangle([(x - 2) * TILE, (y - 2) * TILE, (x + w + 2) * TILE - 1, (y + h + 2) * TILE - 1], outline=RING, width=2)
    draw.rectangle([x * TILE, y * TILE, (x + w) * TILE - 1, (y + h) * TILE - 1], outline=OUTLINE, width=4)
    for name, colour in DOTS:
        for px, py in camp[name]:
            draw.ellipse([px * TILE + 8, py * TILE + 8, px * TILE + 24, py * TILE + 24], fill=colour)
    px, py = camp["exit"]
    draw.ellipse([px * TILE + 8, py * TILE + 8, px * TILE + 24, py * TILE + 24], fill=EXIT)
    image.alpha_composite(layer)
    return image.convert("RGB")


def fit(image, width):
    return image.resize((width, max(1, round(image.height * width / image.width))), Image.LANCZOS)


def crop(image, entry):
    x, y, w, h = entry["camp"]["rect"]
    box = (max(0, x - CROP_MARGIN) * TILE, max(0, y - CROP_MARGIN) * TILE, min(image.width // TILE, x + w + CROP_MARGIN) * TILE, min(image.height // TILE, y + h + CROP_MARGIN) * TILE)
    return image.crop(box)


def stack(images):
    page = Image.new("RGB", (sum(i.width for i in images) + ROW_GAP * (len(images) - 1), max(i.height for i in images)), (20, 20, 28))
    left = 0
    for image in images:
        page.paste(image, (left, 0))
        left += image.width + ROW_GAP
    return page


def pair(key, before, after, fields):
    shots = [render(fields[0], before), render(fields[1], after)]
    whole = stack([fit(s, SIDE) for s in shots])
    close = stack([fit(crop(s, e), CROP_WIDTH) for s, e in zip(shots, (before, after))])
    return whole, close


def save_all(before_field, after_field, out, keys=None):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    first, second = entries(before_field), entries(after_field)
    written = []
    for key in sorted(set(first) & set(second)):
        if keys and key not in keys:
            continue
        whole, close = pair(key, first[key], second[key], (before_field, after_field))
        for suffix, image in (("map", whole), ("camp", close)):
            path = out / f"{key}-{suffix}.png"
            image.save(path)
            written.append(path)
    return written


def main():
    parser = argparse.ArgumentParser(prog="review.py")
    parser.add_argument("--before", required=True)
    parser.add_argument("--after", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("keys", nargs="*")
    args = parser.parse_args()
    for path in save_all(args.before, args.after, args.out, set(args.keys)):
        print(path)


if __name__ == "__main__":
    sys.exit(main())
