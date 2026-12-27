import sys
from pathlib import Path

from PIL import Image, ImageOps

from common import STATE, TRAINERS, png_bytes, scaled, write_bytes, write_png_pair

COLS = 4
CHARACTERS = STATE / "iberia" / "characters"
DEFAULT = "trchar000"
PLACEHOLDER = "placeholder.png"
CELL = 64
WINDOW = (2, 6, 62, 62)
ROW_OF_DIRECTION = {0: 0, 6: 1, 2: 2, 4: 3}
PALETTE = {
    "C": (200, 48, 48, 255),
    "H": (92, 58, 36, 255),
    "S": (240, 196, 160, 255),
    "J": (52, 98, 170, 255),
    "T": (58, 58, 84, 255),
    "B": (30, 30, 40, 255),
}
ART_WIDTH = 16
ART_HEIGHT = 24
SHADOW = {22: (3, 13), 23: (5, 11)}
SHADOW_PIXEL = (0, 0, 0, 77)

HEADS = {
    "down": [
        "......CCCC......",
        "....CCCCCCCC....",
        "...CCCCCCCCCC...",
        "...CCCCCCCCCC...",
        "..CCCCCCCCCCCC..",
        "...HSSSSSSSSH...",
        "...HSBSSSSBSH...",
        "...HSSSSSSSSH...",
        "....SSSSSSSS....",
        ".....SSSSSS.....",
    ],
    "up": [
        "......CCCC......",
        "....CCCCCCCC....",
        "...CCCCCCCCCC...",
        "...CCCCCCCCCC...",
        "...CCCCCCCCCC...",
        "...HHHHHHHHHH...",
        "...HHHHHHHHHH...",
        "...HHHHHHHHHH...",
        "....HHHHHHHH....",
        ".....SSSSSS.....",
    ],
    "left": [
        "......CCCC......",
        "....CCCCCCCC....",
        "...CCCCCCCCCC...",
        "..CCCCCCCCCCC...",
        ".CCCCCCCCCCCC...",
        "..SSSSSSHHHH....",
        "..SBSSSSHHHH....",
        "..SSSSSSHHHH....",
        "...SSSSSHHH.....",
        "....SSSSS.......",
    ],
}
BODIES = {
    "front": [
        "....JJJJJJJJ....",
        "...JJJJJJJJJJ...",
        "..SJJJJJJJJJJS..",
        "..SJJJJJJJJJJS..",
        "..SJJJJJJJJJJS..",
        "...JJJJJJJJJJ...",
        "...JJJJJJJJJJ...",
    ],
    "side": [
        "....JJJJJJJJ....",
        "....JJJJJJJJ....",
        "....JJJJJJJJ....",
        "....JJJJJJJJ....",
        "....JSSJJJJJ....",
        "....JJJJJJJJ....",
        "....JJJJJJJJ....",
    ],
}
LEGS = {
    "front": {
        "stand": [
            "....TTTTTTTT....",
            "....TTT..TTT....",
            "....TTT..TTT....",
            "....TTT..TTT....",
            "...BBBB..BBBB...",
        ],
        "step": [
            "....TTTTTTTT....",
            "....TTT..TTT....",
            "....TTT..TTT....",
            "....TTT..BBBB...",
            "...BBBB.........",
        ],
    },
    "side": {
        "stand": [
            "....TTTTTTTT....",
            ".....TTTTTT.....",
            ".....TTTTTT.....",
            ".....TTTTTT.....",
            "...BBBBBBB......",
        ],
        "step": [
            "....TTTTTTTT....",
            "....TTT..TTT....",
            "...TTT....TTT...",
            "...TTT.....TT...",
            "..BBBB......BB..",
        ],
    },
}
FACINGS = (("down", "front"), ("left", "side"), ("right", "side"), ("up", "front"))
PHASES = ("stand", "step", "stand", "step-flip")


def legs_for(kind, phase):
    rows = LEGS[kind]["step" if phase.startswith("step") else "stand"]
    return [row[::-1] for row in rows] if phase.endswith("flip") else rows


def draw_frame(facing, kind, phase):
    head = HEADS["left" if facing == "right" else facing]
    rows = head + BODIES[kind] + legs_for(kind, phase)
    frame = Image.new("RGBA", (ART_WIDTH, ART_HEIGHT), (0, 0, 0, 0))
    pixels = frame.load()
    for y, row in enumerate(rows):
        for x, code in enumerate(row):
            if code in PALETTE:
                pixels[x, y] = PALETTE[code]
    for y, (start, end) in SHADOW.items():
        for x in range(start, end):
            pixels[x, y] = SHADOW_PIXEL
    return ImageOps.mirror(frame) if facing == "right" else frame


def draw_sheet():
    sheet = Image.new("RGBA", (ART_WIDTH * COLS * 2, ART_HEIGHT * len(FACINGS) * 2), (0, 0, 0, 0))
    for row, (facing, kind) in enumerate(FACINGS):
        for col, phase in enumerate(PHASES):
            sheet.paste(scaled(draw_frame(facing, kind, phase), 2), (col * ART_WIDTH * 2, row * ART_HEIGHT * 2))
    return sheet


def placeholder():
    path = TRAINERS / PLACEHOLDER
    data = png_bytes(draw_sheet())
    if not path.is_file() or path.read_bytes() != data:
        write_bytes(path, data)
    return path


def stills(sheet, label, window=None):
    width, height = sheet.width // COLS, sheet.height // len(FACINGS)
    if width < 8 or height < 8 or max(sheet.size) > 4096:
        raise ValueError(f"trainer sheet {label}: unusable size {sheet.size}")
    left, top, right, bottom = window or (0, 0, width, height)
    return {
        direction: scaled(sheet.crop((left, row * height + top, right, row * height + bottom)), 2)
        for direction, row in ROW_OF_DIRECTION.items()
    }


def place(images, directory):
    for direction, image in images.items():
        write_png_pair(directory, f"still-{direction}", image)
    width, height = images[0].width // 2, images[0].height // 2
    return {"size": [width, height], "anchor": [width // 2, height - 2]}


def clipped(cell):
    left, top, right, bottom = WINDOW
    box = cell.getbbox()
    return box is not None and (box[0] < left or box[1] < top or box[2] > right or box[3] > bottom)


def default_sheet():
    sheet = Image.open(CHARACTERS / f"{DEFAULT}.png").convert("RGBA")
    if sheet.size != (CELL * COLS, CELL * len(FACINGS)):
        raise ValueError(f"trainer sheet {DEFAULT}.png: unusable size {sheet.size}")
    for row in ROW_OF_DIRECTION.values():
        if clipped(sheet.crop((0, row * CELL, CELL, (row + 1) * CELL))):
            raise ValueError(f"trainer sheet {DEFAULT}.png: art outside the window")
    return sheet


def default_ready():
    return (CHARACTERS / f"{DEFAULT}.png").is_file()


def build_default(out):
    placed = place(stills(default_sheet(), f"{DEFAULT}.png", WINDOW), out / "trainer")
    return {**placed, "set": "iberia", "files": [f"{DEFAULT}.png"]}


def sheet_path(chosen):
    if chosen == PLACEHOLDER:
        return placeholder()
    path = Path(chosen).expanduser()
    return path if path.is_absolute() else TRAINERS / path


def build_sheet(path, out):
    placed = place(stills(Image.open(path).convert("RGBA"), path.name), out / "trainer")
    return {**placed, "set": "placeholder" if path.name == PLACEHOLDER else "custom", "files": [path.name]}


def build(config, out):
    chosen = config["trainer"].get("sheet")
    if chosen:
        return build_sheet(sheet_path(chosen), out)
    if default_ready():
        return build_default(out)
    print("warning: Iberia default walker sheet missing; using the placeholder", file=sys.stderr)
    return build_sheet(placeholder(), out)
