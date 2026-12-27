import argparse
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

import importer
import camp as camping
import pipeline
import renderer
import xpdata

CELL_WIDTH = 240
LABEL_HEIGHT = 44
COLUMNS = 7
PAGE_SIZE = 35
BLOCK_TINT = (255, 0, 0, 0)
CAMP_COLOUR = (255, 255, 0, 255)
BACKGROUND = (24, 24, 28)
INK = (240, 240, 240)
MUTED = (150, 150, 150)
FONT_SIZE = 11


def evaluate(resources, shape, tile_maps):
    rows = []
    for tile_map in tile_maps:
        tileset = resources.tilesets[tile_map.tileset_id]
        try:
            rows.append((tile_map, pipeline.analyse(tile_map, tileset, shape), None))
        except camping.NoCampSpot as error:
            rows.append((tile_map, None, str(error)))
    return rows


def thumbnail(resources, tile_map, result):
    palette = resources.palette(tile_map.tileset_id)
    base, _ = renderer.render(palette, tile_map.layers if result is None else result.layers)
    height = round(base.height * CELL_WIDTH / base.width)
    shot = base.resize((CELL_WIDTH, height), Image.LANCZOS)
    if result is None:
        return shot
    scale = CELL_WIDTH / tile_map.cols
    layer = Image.new("RGBA", shot.size)
    draw = ImageDraw.Draw(layer)
    for y in range(tile_map.rows):
        for x in range(tile_map.cols):
            if not result.walk[y, x]:
                draw.rectangle([x * scale, y * scale, (x + 1) * scale - 1, (y + 1) * scale - 1], fill=BLOCK_TINT)
    x, y, w, h = result.camp["rect"]
    draw.rectangle([x * scale, y * scale, (x + w) * scale, (y + h) * scale], outline=CAMP_COLOUR, width=2)
    shot.alpha_composite(layer)
    return shot


def label(resources, tile_map, result):
    tileset = resources.tilesets[tile_map.tileset_id].name
    head = f"#{tile_map.id} {resources.title(tile_map.id)}"
    if result is None:
        return head, f"{tileset} {tile_map.cols}x{tile_map.rows} no camp spot"
    return head, f"{tileset} {tile_map.cols}x{tile_map.rows} walk {result.ratio:.0%} camp {result.camp['rect'][0]},{result.camp['rect'][1]} cut {result.edited}"


def sheet(resources, rows, path):
    font = ImageFont.load_default(FONT_SIZE)
    cells = [(row, thumbnail(resources, row[0], row[1])) for row in rows]
    cell_height = max(shot.height for _, shot in cells) + LABEL_HEIGHT
    lines = -(-len(cells) // COLUMNS)
    page = Image.new("RGB", (COLUMNS * CELL_WIDTH, lines * cell_height), BACKGROUND)
    draw = ImageDraw.Draw(page)
    for i, ((tile_map, result, _), shot) in enumerate(cells):
        x, y = (i % COLUMNS) * CELL_WIDTH, (i // COLUMNS) * cell_height
        page.paste(shot.convert("RGB"), (x, y))
        head, tail = label(resources, tile_map, result)
        draw.text((x + 3, y + shot.height + 3), head[:38], fill=INK, font=font)
        draw.text((x + 3, y + shot.height + 19), tail, fill=INK if result else MUTED, font=font)
    page.save(path)
    return page.size


def pages(rows):
    ranked = sorted(rows, key=lambda row: (row[1] is None, row[0].id))
    return [ranked[i : i + PAGE_SIZE] for i in range(0, len(ranked), PAGE_SIZE)]


def main():
    parser = argparse.ArgumentParser(prog="candidates.py")
    parser.add_argument("--out", required=True)
    parser.add_argument("--camp-from", default=str(importer.HERE.parents[1] / "assets" / "field" / "maps.json"))
    parser.add_argument("--root", default=str(xpdata.IBERIA))
    args = parser.parse_args()
    resources = pipeline.Resources(args.root)
    rows = evaluate(resources, importer.read_shape(args.camp_from), pipeline.survey(resources))
    out = Path(args.out)
    for number, page in enumerate(pages(rows), 1):
        target = out if number == 1 else out.with_name(f"{out.stem}-{number}{out.suffix}")
        print(target, sheet(resources, page, target))
    print(json.dumps({"candidates": len(rows), "with_camp": sum(1 for row in rows if row[1] is not None)}))


if __name__ == "__main__":
    main()
