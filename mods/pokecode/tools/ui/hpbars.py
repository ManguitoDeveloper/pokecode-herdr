import argparse
import sys
from pathlib import Path

TOOLS = Path(__file__).resolve().parents[1]
MOD = TOOLS.parent
sys.path.insert(0, str(TOOLS / "sprites"))

from PIL import Image

from common import BUILD, png_bytes, scaled, write_bytes

SHEET = BUILD / "hp-bars" / "b2w2-hp-bars-sheet.png"
OUT = MOD / "assets" / "ui" / "hpbar"
SCALE = 4
STRIP = 1024
BACKGROUND = (124, 112, 57)
DIGIT_KEY = (0, 127, 70)
BLACK = (16, 16, 16)
WHITE = (243, 243, 243)
GREY = (154, 146, 154)
CLEAR = (0, 0, 0, 0)
GREEN_SHADE = (0, 138, 40)
GREEN_LIGHT = (0, 251, 73)
BLUE_SHADE = (0, 121, 154)
BLUE_LIGHT = (0, 186, 243)

HP_CAP = (12, 111, 1, 5)
HP_STRIPS = {
    "empty": (13, 111, 1, 5),
    "red": (64, 111, 1, 5),
    "yellow": (13, 117, 1, 5),
    "green": (64, 117, 1, 5),
}
EXP_CAP = (12, 123, 1, 4)
EXP_FILL = (13, 123, 2, 4)
EXP_EMPTY = (13, 128, 2, 4)
PLATES = {
    "black": {"left": (144, 47, 38, 12), "mid": (182, 47, 2, 12), "right": (230, 47, 18, 12)},
    "white": {"left": (144, 87, 38, 12), "mid": (182, 87, 2, 12), "right": (230, 87, 18, 12)},
}
PLATE_TRACK_ROWS = range(2, 5)
BADGE_COLUMNS = range(21, 37)
BADGE_ROWS = range(1, 6)
WIDEN_PAIR = (28, 30)
WIDEN_COPIES = 11
WORD = "USAGE"
WORD_ORIGIN = (22, 1)
ADVANCE = 7
FULL = 1.0
HALF = 0.5
WHITE_COVERAGE = 0.75
GREY_COVERAGE = 0.25
DIGIT_ORIGIN = 145
DIGIT_PITCH = 9
DIGIT_ROW = 111
CELL = 8
SLASH_ART = (88, 53, 5, 6)
SLASH_AT = (1, 1)
FONT_SCALE = 6
FONT_HEIGHT = 11
FONT_PREFIX = "font-"
FONT_COLUMNS = (8, 171)
FONT_WHITE = (255, 255, 255)
FONT_OUTLINE = (33, 33, 33)
FONT_BANDS = (
    (169, 177, 1, dict(enumerate("0123456789:;<=?@"))),
    (179, 187, 1, dict(enumerate("ABCDEFGHIJKLMNOPQRSTUVWXYZ"))),
    (189, 197, 1, dict(enumerate("abcdefghijklmnopqrstuvwxyz"))),
    (199, 209, 0, {10: "'", 11: "(", 12: ")", 13: "*", 14: "+", 15: ","}),
    (210, 218, 1, {0: "-", 1: ".", 2: "/"}),
)
PERCENT_MASK = ("11001", "11010", "00010", "00100", "01000", "01011", "10011")
PERCENT_TOP = 2
CLOSE_MASK = (
    "1100000011",
    "1110000111",
    "0111001110",
    "0011111100",
    "0001111000",
    "0001111000",
    "0011111100",
    "0111001110",
    "1110000111",
    "1100000011",
)
CLOSE_NAME = "font-close"

MASKS = {
    "H": ("11011", "11011", "11111", "11011", "11011"),
    "P": ("1111h", "11011", "1111h", "11000", "11000"),
    "U": ("11011", "11011", "11011", "11011", "h111h"),
    "S": ("h1111", "11000", "h111h", "00011", "1111h"),
    "A": ("h111h", "11011", "11111", "11011", "11011"),
    "G": ("h1111", "11000", "11011", "11011", "h1111"),
    "E": ("11111", "11000", "11110", "11000", "11111"),
}
WEIGHTS = {"1": FULL, "h": HALF, "0": 0.0}


def box(rect):
    x, y, w, h = rect
    return (x, y, x + w, y + h)


def read_sheet(sheet=SHEET):
    with Image.open(sheet) as image:
        return image.convert("RGBA")


def crop(sheet, rect):
    return sheet.crop(box(rect))


def keyed(image, colour):
    out = image.copy()
    for y in range(out.height):
        for x in range(out.width):
            if out.getpixel((x, y))[:3] == colour:
                out.putpixel((x, y), CLEAR)
    return out


def recolour(image, mapping):
    out = image.copy()
    for y in range(out.height):
        for x in range(out.width):
            pixel = out.getpixel((x, y))
            if pixel[:3] in mapping:
                out.putpixel((x, y), mapping[pixel[:3]] + (255,))
    return out


def keep_only(image, keep):
    out = image.copy()
    for y in range(out.height):
        for x in range(out.width):
            if out.getpixel((x, y))[:3] not in keep:
                out.putpixel((x, y), CLEAR)
    return out


def tile(image, length=STRIP):
    out = Image.new("RGBA", (length, image.height), CLEAR)
    for x in range(0, length, image.width):
        out.paste(image, (x, 0))
    return out


def weight(row, index):
    if 0 <= index < len(row):
        return WEIGHTS[row[index]]
    return 0.0


def coverage(row, column, rows_below):
    shift = HALF * rows_below
    whole = int(shift)
    fraction = shift - whole
    return (1 - fraction) * weight(row, column - whole) + fraction * weight(row, column - whole - 1)


def letter(glyph):
    cells = {}
    rows = MASKS[glyph]
    for r, row in enumerate(rows):
        for column in range(len(row) + 2):
            level = coverage(row, column, len(rows) - 1 - r)
            if level >= WHITE_COVERAGE:
                cells[(column, r)] = WHITE
            elif level >= GREY_COVERAGE:
                cells[(column, r)] = GREY
    return cells


def draw_word(image, word=WORD, origin=WORD_ORIGIN):
    ox, oy = origin
    for index, glyph in enumerate(word):
        for (column, r), colour in letter(glyph).items():
            image.putpixel((ox + index * ADVANCE + column, oy + r), colour + (255,))
    return image


def painted_out(left):
    out = left.copy()
    for y in BADGE_ROWS:
        for x in BADGE_COLUMNS:
            if out.getpixel((x, y))[:3] in (WHITE, GREY):
                out.putpixel((x, y), BLACK + (255,))
    return out


def widened(left):
    start, end = WIDEN_PAIR
    out = Image.new("RGBA", (left.width + WIDEN_COPIES * (end - start), left.height), CLEAR)
    out.paste(left.crop((0, 0, end, left.height)), (0, 0))
    pair = left.crop((start, 0, end, left.height))
    for copy in range(WIDEN_COPIES):
        out.paste(pair, (end + copy * (end - start), 0))
    out.paste(left.crop((end, 0, left.width, left.height)), (end + WIDEN_COPIES * (end - start), 0))
    return out


def usage_left(sheet, theme):
    cut = keyed(crop(sheet, PLATES[theme]["left"]), BACKGROUND)
    return draw_word(widened(painted_out(cut)))


def plate_mid(sheet, theme):
    cut = keyed(crop(sheet, PLATES[theme]["mid"]), BACKGROUND)
    for y in PLATE_TRACK_ROWS:
        for x in range(cut.width):
            cut.putpixel((x, y), CLEAR)
    return tile(cut)


def digit(sheet, index):
    cell = crop(sheet, (DIGIT_ORIGIN + DIGIT_PITCH * index, DIGIT_ROW, CELL, CELL))
    return keyed(cell, DIGIT_KEY)


def ring(cell, colour):
    lit = {(x, y) for y in range(cell.height) for x in range(cell.width) if cell.getpixel((x, y))[3] > 0}
    for x, y in lit:
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                near = (x + dx, y + dy)
                if 0 <= near[0] < cell.width and 0 <= near[1] < cell.height and near not in lit:
                    cell.putpixel(near, colour + (255,))
    return cell


def slash(sheet):
    art = keep_only(crop(sheet, SLASH_ART), (WHITE, GREY))
    cell = Image.new("RGBA", (CELL, CELL), CLEAR)
    cell.paste(art, SLASH_AT, art)
    return ring(cell, BLACK)


def font_name(char):
    return f"{FONT_PREFIX}{ord(char):02x}"


def column_runs(sheet, top, bottom, columns=FONT_COLUMNS):
    start, stop = columns
    lit = [any(sheet.getpixel((x, y))[:3] != BACKGROUND for y in range(top, bottom + 1)) for x in range(start, stop)]
    runs = []
    first = None
    for index, on in enumerate(lit + [False]):
        if on and first is None:
            first = index
        if not on and first is not None:
            runs.append((start + first, start + index - 1))
            first = None
    return runs


def font_glyph(sheet, run, band):
    top, bottom, offset = band
    cut = keyed(sheet.crop((run[0], top, run[1] + 1, bottom + 1)), BACKGROUND)
    canvas = Image.new("RGBA", (cut.width, FONT_HEIGHT), CLEAR)
    canvas.paste(cut, (0, offset))
    return canvas


def masked(mask, size, origin):
    cell = Image.new("RGBA", size, CLEAR)
    for r, row in enumerate(mask):
        for column, bit in enumerate(row):
            if bit == "1":
                cell.putpixel((origin[0] + column, origin[1] + r), FONT_WHITE + (255,))
    return ring(cell, FONT_OUTLINE)


def percent_glyph():
    return masked(PERCENT_MASK, (len(PERCENT_MASK[0]) + 2, FONT_HEIGHT), (1, PERCENT_TOP))


def close_glyph():
    size = len(CLOSE_MASK) + 2
    return masked(CLOSE_MASK, (size, size), (1, 1))


def font_pieces(sheet):
    found = {}
    for top, bottom, offset, chars in FONT_BANDS:
        runs = column_runs(sheet, top, bottom)
        for index, char in chars.items():
            found[font_name(char)] = font_glyph(sheet, runs[index], (top, bottom, offset))
    found[font_name("%")] = percent_glyph()
    found[CLOSE_NAME] = close_glyph()
    return found


def pieces(sheet):
    found = {"hp-cap": crop(sheet, HP_CAP)}
    for name, rect in HP_STRIPS.items():
        found[f"hp-{name}"] = tile(crop(sheet, rect))
    found["hp-blue"] = tile(
        recolour(crop(sheet, HP_STRIPS["green"]), {GREEN_SHADE: BLUE_SHADE, GREEN_LIGHT: BLUE_LIGHT})
    )
    found["exp-cap"] = crop(sheet, EXP_CAP)
    found["exp-fill"] = tile(crop(sheet, EXP_FILL))
    found["exp-empty"] = tile(crop(sheet, EXP_EMPTY))
    for theme in PLATES:
        found[f"plate-{theme}-left-usage"] = usage_left(sheet, theme)
        found[f"plate-{theme}-mid"] = plate_mid(sheet, theme)
        found[f"plate-{theme}-right"] = keyed(crop(sheet, PLATES[theme]["right"]), BACKGROUND)
    for index in range(10):
        found[f"digit-{index}"] = digit(sheet, index)
    found["digit-slash"] = slash(sheet)
    found.update(font_pieces(sheet))
    return found


def columns_uniform(sheet, x, y, width, height):
    first = [sheet.getpixel((x, y + row)) for row in range(height)]
    return all(sheet.getpixel((x + c, y + row)) == first[row] for c in range(width) for row in range(height))


def repeats(sheet, x, y, width, height, period):
    return all(
        sheet.getpixel((x + c, y + row)) == sheet.getpixel((x + c % period, y + row))
        for c in range(width)
        for row in range(height)
    )


def solid_black(sheet, x, y, width, height):
    return all(sheet.getpixel((x + c, y + r))[:3] == BLACK for c in range(width) for r in range(height))


def check(sheet=SHEET):
    try:
        loaded = read_sheet(sheet)
    except OSError as error:
        return [f"hpbars: {sheet}: {error}"]
    if loaded.size != (255, 311):
        return [f"hpbars: sheet is {loaded.size}, not (255, 311)"]
    found = []
    for name, (x, y, _, h) in HP_STRIPS.items():
        if not columns_uniform(loaded, x, y, 48, h):
            found.append(f"hpbars.hp-{name}: strip is not uniform")
        if not solid_black(loaded, x - 1, y, 1, 1) or not solid_black(loaded, x + 48, y, 1, 1):
            found.append(f"hpbars.hp-{name}: frame is not black")
    for name, rect in (("fill", EXP_FILL), ("empty", EXP_EMPTY)):
        if not repeats(loaded, 13, rect[1], 80, 4, 2):
            found.append(f"hpbars.exp-{name}: tile does not repeat every 2 px")
    for theme, parts in PLATES.items():
        _, y, _, _ = parts["mid"]
        for row in (y + 1, y + 5):
            if not solid_black(loaded, 181, row, 50, 1):
                found.append(f"hpbars.plate-{theme}: row {row} is not black")
        for row in range(12):
            if row not in PLATE_TRACK_ROWS and not repeats(loaded, 182, y + row, 48, 1, 2):
                found.append(f"hpbars.plate-{theme}: middle row {row} does not repeat every 2 px")
    for index in range(10):
        cell = crop(loaded, (DIGIT_ORIGIN + DIGIT_PITCH * index, DIGIT_ROW, CELL, CELL))
        if any(cell.getpixel((x, y))[:3] == BACKGROUND for x in range(CELL) for y in range(CELL)):
            found.append(f"hpbars.digit-{index}: holds the sheet background")
    for top, bottom, _, chars in FONT_BANDS:
        have = len(column_runs(loaded, top, bottom))
        if have <= max(chars):
            found.append(f"hpbars.font: rows {top}-{bottom} hold {have} glyphs, {max(chars) + 1} needed")
    start, end = WIDEN_PAIR
    for theme in PLATES:
        cut = painted_out(crop(loaded, PLATES[theme]["left"]))
        if not solid_black(cut, start, 0, end - start, 7):
            found.append(f"hpbars.plate-{theme}-left: widening pair is not black in rows 0-6")
    return found


def build(out=OUT, sheet=SHEET):
    loaded = read_sheet(sheet)
    written = []
    for name, image in pieces(loaded).items():
        target = out / f"{name}-s2@2x.png"
        factor = FONT_SCALE if name.startswith(FONT_PREFIX) else SCALE
        write_bytes(target, png_bytes(scaled(image, factor)))
        written.append(target)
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
