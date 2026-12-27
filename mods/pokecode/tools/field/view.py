import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from catalog import sheet as ets

BUILD = ets.STATE / "build"
MAGENTA = (255, 0, 255, 255)
INK = (20, 20, 20, 255)
PAPER = (236, 236, 236, 255)
BLOCK_TINT = (255, 0, 0, 60)
BLOCK_EDGE = (255, 0, 0, 170)
GRID_LINE = (0, 0, 0, 90)
ROWS_PER_COLUMN = 25
LABEL_WIDTH = 34
HEADER_HEIGHT = 14
SHEET_WIDTH = 1400
PAD = 4
GAP = 10
SECTION_HEADER = 20
PAGE_HEIGHT = 1300
FILL_REPEAT = 3
GRASS_ID = "grass-flat"
FONT = ImageFont.load_default(10)
FONT_BOLD = ImageFont.load_default(12)


def over(base, layer):
    out = base.copy()
    out.alpha_composite(layer)
    return out


def tile_crop(sheet, rect, scale=1):
    col, row, w, h = rect
    box = (col * ets.TILE, row * ets.TILE, (col + w) * ets.TILE, (row + h) * ets.TILE)
    crop = sheet.crop(box)
    return crop.resize((crop.width * scale, crop.height * scale), Image.NEAREST) if scale > 1 else crop


def rows_column(sheet, start, count, grid, scale):
    crop = tile_crop(sheet, [0, start, 8, count], scale)
    column = over(Image.new("RGBA", crop.size, MAGENTA), crop)
    if grid:
        draw = ImageDraw.Draw(column, "RGBA")
        step = ets.TILE * scale
        for x in range(0, column.width, step):
            draw.line([(x, 0), (x, column.height)], fill=GRID_LINE)
        for y in range(0, column.height, step):
            draw.line([(0, y), (column.width, y)], fill=GRID_LINE)
    return column


def render_rows(sheet, start, end, grid, scale, per):
    total = sheet.height // ets.TILE
    end = min(end, total - 1)
    count = end - start + 1
    columns = -(-count // per)
    step = ets.TILE * scale
    column_width = LABEL_WIDTH + 8 * step
    canvas = Image.new("RGBA", (columns * column_width, HEADER_HEIGHT + min(count, per) * step), PAPER)
    draw = ImageDraw.Draw(canvas)
    for c in range(columns):
        first = start + c * per
        n = min(per, end - first + 1)
        x0 = c * column_width + LABEL_WIDTH
        canvas.paste(rows_column(sheet, first, n, grid, scale), (x0, HEADER_HEIGHT))
        for i in range(8):
            draw.text((x0 + i * step + step // 2, 0), str(i), fill=INK, font=FONT, anchor="mt")
        for i in range(n):
            draw.text((x0 - 4, HEADER_HEIGHT + i * step + step // 2), str(first + i), fill=INK, font=FONT, anchor="rm")
    return canvas


def tiled(image, cols, rows):
    out = Image.new("RGBA", (image.width * cols, image.height * rows))
    for y in range(rows):
        for x in range(cols):
            out.paste(image, (x * image.width, y * image.height))
    return out


def piece_image(piece, sheet, stats, backdrop):
    rect = piece["rect"]
    art = ets.cleared(tile_crop(sheet, rect), piece, stats)
    if piece["kind"] == "fill":
        return tiled(art, FILL_REPEAT, FILL_REPEAT)
    if "repeat" in piece:
        art = tiled(art, *piece["repeat"])
    ground = tiled(backdrop, -(-art.width // backdrop.width), -(-art.height // backdrop.height)).crop((0, 0, art.width, art.height))
    image = over(ground, art)
    tint = Image.new("RGBA", image.size)
    tint_blocked(tint, ets.blocked_tiles(piece, stats), 0, 0)
    return over(image, tint)


def tint_blocked(image, blocked, col, row):
    overlay = Image.new("RGBA", image.size)
    draw = ImageDraw.Draw(overlay)
    for (y, x), flag in np.ndenumerate(blocked):
        if flag:
            x0, y0 = (col + x) * ets.TILE, (row + y) * ets.TILE
            draw.rectangle([x0, y0, x0 + ets.TILE - 1, y0 + ets.TILE - 1], fill=BLOCK_TINT, outline=BLOCK_EDGE)
    image.alpha_composite(overlay)


def sample_images(sample, pieces, sheet, stats):
    size = (sample["cols"] * ets.TILE, sample["rows"] * ets.TILE)
    placed = sorted(
        ets.expand(sample, pieces),
        key=lambda t: (ets.DRAW_ORDER[t[0]["layer"]], t[2] + t[0]["rect"][3] if t[0]["layer"] != "ground" else 0),
    )
    clean = Image.new("RGBA", size, MAGENTA)
    for piece, col, row in placed:
        clean.alpha_composite(ets.cleared(tile_crop(sheet, piece["rect"]), piece, stats), (col * ets.TILE, row * ets.TILE))
    marked = clean.copy()
    for piece, col, row in placed:
        tint_blocked(marked, ets.blocked_tiles(piece, stats), col, row)
    return clean, marked


def sample_panel(sample, pieces, sheet, stats):
    clean, marked = sample_images(sample, pieces, sheet, stats)
    title = f'{sample["id"]}  {sample["cols"]}x{sample["rows"]} tiles   left: look   right: blocked tiles in red'
    out = Image.new("RGBA", (clean.width * 2 + 3 * GAP, clean.height + 2 * GAP + 14), PAPER)
    out.paste(clean, (GAP, GAP + 14))
    out.paste(marked, (clean.width + 2 * GAP, GAP + 14))
    ImageDraw.Draw(out).text((GAP, GAP - 2), title, fill=INK, font=FONT)
    return out


def walk_label(piece):
    return piece["walk"] if isinstance(piece["walk"], str) else "grid"


def panel(piece, sheet, stats, backdrop):
    image = piece_image(piece, sheet, stats, backdrop)
    lines = [piece["id"], f'{piece["kind"]}/{piece["layer"]} w{piece["weight"]}', f'{piece["rect"]} {walk_label(piece)}']
    measure = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    text_width = max(int(measure.textlength(line, font=FONT)) for line in lines)
    width = max(image.width + 2 * PAD, text_width) + GAP
    height = image.height + 2 * PAD + len(lines) * 12 + GAP
    out = Image.new("RGBA", (width, height), PAPER)
    draw = ImageDraw.Draw(out)
    draw.rectangle([0, 0, image.width + 2 * PAD - 1, image.height + 2 * PAD - 1], outline=INK)
    out.paste(image, (PAD, PAD))
    for i, line in enumerate(lines):
        draw.text((0, image.height + 2 * PAD + 2 + i * 12), line, fill=INK, font=FONT)
    return out


def shelves(panels):
    placed, x, y, shelf_height = [], 0, 0, 0
    for item in panels:
        if x and x + item.width > SHEET_WIDTH:
            x, y, shelf_height = 0, y + shelf_height, 0
        placed.append((item, x, y))
        x += item.width
        shelf_height = max(shelf_height, item.height)
    return placed, y + shelf_height


def section_canvas(name, panels):
    placed, height = shelves(panels)
    canvas = Image.new("RGBA", (SHEET_WIDTH, SECTION_HEADER + height), PAPER)
    ImageDraw.Draw(canvas).text((0, 3), f"{name} ({len(panels)})", fill=INK, font=FONT_BOLD)
    for item, x, y in placed:
        canvas.paste(item, (x, SECTION_HEADER + y))
    return canvas


def render_sections(catalog, sheet, stats, kinds):
    pieces = catalog["pieces"]
    by_id = {p["id"]: p for p in pieces}
    backdrop = tile_crop(sheet, by_id[GRASS_ID]["rect"])
    sections = []
    if not kinds or "samples" in kinds:
        sections.append(("samples", [sample_panel(s, by_id, sheet, stats) for s in catalog.get("samples", [])]))
    for kind in ets.KINDS:
        members = [p for p in pieces if p["kind"] == kind]
        if members and (not kinds or kind in kinds):
            sections.append((kind, [panel(p, sheet, stats, backdrop) for p in members]))
    return [section_canvas(name, panels) for name, panels in sections]


def stack(canvases):
    out = Image.new("RGBA", (SHEET_WIDTH, sum(c.height for c in canvases)), PAPER)
    y = 0
    for canvas in canvases:
        out.paste(canvas, (0, y))
        y += canvas.height
    return out


def paginate(canvases):
    pages, current, height = [], [], 0
    for canvas in canvases:
        if current and height + canvas.height > PAGE_HEIGHT:
            pages.append(current)
            current, height = [], 0
        current.append(canvas)
        height += canvas.height
    return pages + [current]


def save(image, name):
    BUILD.mkdir(parents=True, exist_ok=True)
    path = BUILD / name
    image.convert("RGB").save(path)
    print(path)


def load_checked():
    sheet = ets.open_sheet()
    stats = ets.TileStats(sheet)
    catalog = ets.load_catalog()
    errors = ets.validate(catalog, sheet, stats)
    return catalog, sheet, stats, errors


def command_sync(args):
    source = Path(args.source).expanduser()
    if not source.is_file():
        raise SystemExit(f"no such file: {source}")
    print(ets.sync(source), ets.digest(ets.sheet_path()))


def command_rows(args):
    sheet = ets.open_sheet()
    save(render_rows(sheet, args.start, args.end, args.grid, args.scale, args.per), f"rows-{args.start}-{args.end}.png")


def command_check(_):
    catalog, _, _, errors = load_checked()
    for error in errors:
        print("FAIL", error)
    if errors:
        sys.exit(1)
    counts = {}
    for piece in catalog["pieces"]:
        counts[piece["kind"]] = counts.get(piece["kind"], 0) + 1
    print("ok", len(catalog["pieces"]), "pieces", counts)


def command_pieces(args):
    catalog, sheet, stats, errors = load_checked()
    for error in errors:
        print("FAIL", error)
    if errors:
        sys.exit(1)
    sections = render_sections(catalog, sheet, stats, args.kind)
    if args.pages:
        for number, page in enumerate(paginate(sections), 1):
            save(stack(page), f"catalog-{number}.png")
        return
    name = "catalog.png" if not args.kind else f'catalog-{"-".join(args.kind)}.png'
    save(stack(sections), name)


def build_parser():
    parser = argparse.ArgumentParser(prog="view.py")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("sync")
    p.add_argument("--source", required=True)
    p.set_defaults(run=command_sync)
    p = sub.add_parser("rows")
    p.add_argument("start", type=int)
    p.add_argument("end", type=int)
    p.add_argument("--grid", action="store_true")
    p.add_argument("--scale", type=int, default=1)
    p.add_argument("--per", type=int, default=ROWS_PER_COLUMN)
    p.set_defaults(run=command_rows)
    p = sub.add_parser("check")
    p.set_defaults(run=command_check)
    p = sub.add_parser("pieces")
    p.add_argument("--kind", nargs="*", choices=("samples",) + ets.KINDS, default=[])
    p.add_argument("--pages", action="store_true")
    p.set_defaults(run=command_pieces)
    return parser


if __name__ == "__main__":
    args = build_parser().parse_args()
    args.run(args)
