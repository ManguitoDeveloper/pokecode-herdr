from functools import reduce
from statistics import median

from PIL import Image, ImageChops

import sheetkey
import trainer

PANEL_COLUMNS = 3
PANEL_ROWS = (3, 4)
FLAT_SHARE = 0.15
SOURCE_ROW = {"down": 1, "left": 2, "right": 3, "up": 0}
SOURCE_COLUMN = (0, 1, 0, 2)


def uniform_colour(strip):
    low, high = zip(*strip.getextrema())
    return low if low == high else None


def line_colours(rgb):
    strips = [rgb.crop((0, y, rgb.width, y + 1)) for y in range(rgb.height)]
    strips += [rgb.crop((x, 0, x + 1, rgb.height)) for x in range(rgb.width)]
    return {colour for colour in map(uniform_colour, strips) if colour is not None}


def empty_colours(rgb):
    counts = sorted(rgb.getcolors(rgb.width * rgb.height), reverse=True)
    flat = {colour for count, colour in counts if count >= FLAT_SHARE * rgb.width * rgb.height}
    return flat | {counts[0][1]} | line_colours(rgb)


def empty_mask(rgb):
    return reduce(ImageChops.lighter, [sheetkey.background_mask(rgb, colour) for colour in empty_colours(rgb)])


def runs_of(profile):
    found = []
    for at, flag in enumerate(profile):
        if not flag:
            continue
        if found and found[-1][1] == at - 1:
            found[-1][1] = at
        else:
            found.append([at, at])
    return [(start, end + 1) for start, end in found]


def edges_of(spans, limit):
    inner = [(left[1] + right[0]) / 2 for left, right in zip(spans, spans[1:])]
    pitch = median(right - left for left, right in zip(inner, inner[1:]))
    bounds = [inner[0] - pitch, *inner, inner[-1] + pitch]
    return [min(limit, max(0, round(bound))) for bound in bounds]


def panel_spans(mask):
    columns = runs_of(mask.getprojection()[0])
    if len(columns) != 2 * PANEL_COLUMNS:
        return None
    chosen = columns[-PANEL_COLUMNS:]
    strip = mask.crop((chosen[0][0], 0, chosen[-1][1], mask.height))
    rows = runs_of(strip.getprojection()[1])
    if len(rows) not in PANEL_ROWS:
        return None
    return chosen, rows


def keyed_cell(image, empty, box):
    cell = image.crop(box)
    cell.putalpha(sheetkey.connected(empty.crop(box)))
    return cell


def build_sheet(image, empty, columns, rows):
    xs = edges_of(columns, image.width)
    ys = edges_of(rows, image.height)
    cells = {(row, col): keyed_cell(image, empty, (xs[col], ys[row], xs[col + 1], ys[row + 1])) for row in range(len(rows)) for col in range(PANEL_COLUMNS)}
    width = max(cell.width for cell in cells.values())
    height = max(cell.height for cell in cells.values())
    sheet = Image.new("RGBA", (width * trainer.COLS, height * len(trainer.FACINGS)))
    for out_row, (facing, _) in enumerate(trainer.FACINGS):
        source = SOURCE_ROW[facing]
        for out_col, source_col in enumerate(SOURCE_COLUMN):
            cell = cells.get((source, source_col))
            if cell is not None:
                sheet.paste(cell, (out_col * width + (width - cell.width) // 2, out_row * height))
    return sheet


def convert(image):
    if sheetkey.corner_colour(image) is None:
        return None
    empty = empty_mask(image.convert("RGB"))
    found = panel_spans(ImageChops.invert(empty))
    if found is None:
        return None
    return build_sheet(image, empty, *found)
