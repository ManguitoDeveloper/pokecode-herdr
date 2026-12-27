import argparse
import sys
from collections import deque
from pathlib import Path

TOOLS = Path(__file__).resolve().parents[1]
MOD = TOOLS.parent
sys.path.insert(0, str(TOOLS / "sprites"))

from PIL import Image

from common import BUILD, png_bytes, scaled, write_bytes

SHEET = BUILD / "icon-picker" / "48051-centered.png"
OUT = MOD / "assets" / "ui" / "status"
CELL = 32
CANVAS = 16
MARGIN = 1
ORB_ART = (9, 9, 23, 23)
OUTLINE = (48, 48, 48, 255)
ROLES = {
    "done": (3, 25),
    "running": (2, 25),
    "failed": (1, 25),
    "waiting": (15, 4),
}
RING_SOURCE = "failed"


def cell_of(sheet, role):
    col, row = ROLES[role]
    return sheet.crop((col * CELL, row * CELL, (col + 1) * CELL, (row + 1) * CELL))


def silhouette(cell):
    background = cell.getpixel((0, 0))
    outside = set()
    queue = deque((x, y) for x in range(CELL) for y in range(CELL) if x in (0, CELL - 1) or y in (0, CELL - 1))
    while queue:
        x, y = queue.popleft()
        if (x, y) in outside or not (0 <= x < CELL and 0 <= y < CELL) or cell.getpixel((x, y)) != background:
            continue
        outside.add((x, y))
        queue.extend(((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)))
    return {(x, y) for x in range(CELL) for y in range(CELL) if (x, y) not in outside}


def box_of(mask):
    xs = [x for x, _ in mask]
    ys = [y for _, y in mask]
    return (min(xs), min(ys), max(xs) + 1, max(ys) + 1)


def fit(art, diameter):
    longest = max(art.size)
    if longest == diameter:
        return art
    if diameter % longest == 0:
        return scaled(art, diameter // longest)
    return art.resize((round(art.width * diameter / longest), round(art.height * diameter / longest)), Image.NEAREST)


def cut(cell):
    mask = silhouette(cell)
    art = Image.new("RGBA", cell.size, (0, 0, 0, 0))
    for point in mask:
        art.putpixel(point, cell.getpixel(point))
    return art.crop(box_of(mask)), mask


def icon(sheet, role):
    art, _ = cut(cell_of(sheet, role))
    diameter = ORB_ART[2] - ORB_ART[0]
    art = fit(art, diameter)
    canvas = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    canvas.paste(art, (MARGIN + (diameter - art.width) // 2, MARGIN + (diameter - art.height) // 2))
    return canvas


def ring(sheet):
    cell = cell_of(sheet, RING_SOURCE)
    mask = silhouette(cell)
    points = sorted(
        (x, y)
        for x, y in mask
        if any(neighbour not in mask for neighbour in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)))
    )
    if any(cell.getpixel(point) != OUTLINE for point in points):
        raise ValueError("the ring is not the outline colour")
    left, top, _, _ = box_of(mask)
    return [(x - left + MARGIN, y - top + MARGIN) for x, y in points]


def svg(points):
    rects = "\n".join(f'<rect x="{x}" y="{y}" width="1" height="1" fill="currentColor"/>' for x, y in points)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{CANVAS}" height="{CANVAS}" '
        f'viewBox="0 0 {CANVAS} {CANVAS}" shape-rendering="crispEdges">\n{rects}\n</svg>\n'
    )


def read_sheet(sheet=SHEET):
    with Image.open(sheet) as image:
        return image.convert("RGBA")


def check(sheet=SHEET):
    try:
        loaded = read_sheet(sheet)
        for role in ROLES:
            box = box_of(silhouette(cell_of(loaded, role)))
            if box != ORB_ART:
                return [f"statusicons.{role}: art box {box} is not {ORB_ART}"]
        ring(loaded)
    except (OSError, ValueError) as error:
        return [f"statusicons: {sheet}: {error}"]
    return []


def build(out=OUT, sheet=SHEET):
    loaded = read_sheet(sheet)
    written = []
    for role in ROLES:
        target = out / f"{role}@half.png"
        write_bytes(target, png_bytes(icon(loaded, role)))
        written.append(target)
    pending = out / "pending.svg"
    write_bytes(pending, svg(ring(loaded)).encode("utf-8"))
    written.append(pending)
    return written


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--sheet", type=Path, default=SHEET)
    args = parser.parse_args()
    problems = check(args.sheet)
    if problems:
        raise SystemExit("\n".join(problems))
    for target in build(args.out, args.sheet):
        print(target)


if __name__ == "__main__":
    main()
