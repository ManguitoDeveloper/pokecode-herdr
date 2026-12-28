from PIL import Image, ImageDraw

import ground
import looks

GAP = 6
LABEL = 16
FILL = (24, 24, 32, 255)
SEAT = (0, 120, 255, 255)
TRAINER = (255, 40, 120, 255)
BLOCKED = (200, 30, 30, 255)


def opened(folder, name):
    with Image.open(folder / name) as image:
        return image.convert("RGBA")


def layers(entry, ground_class):
    found = []
    for piece in entry["bodies"] + entry["caps"]:
        found.append((piece["base"], piece.get("variants", {}).get(ground_class, piece["file"]), piece["x"], piece["y"]))
    found += [(effect["base"], effect["still"], effect["x"], effect["y"]) for effect in entry["fx"]]
    return sorted(found, key=lambda layer: layer[0])


def mark(canvas, entry):
    pen = ImageDraw.Draw(canvas)
    for row, line in enumerate(entry["blocked"]):
        for col, cell in enumerate(line):
            if cell == "1":
                x, y = col * looks.TILE, row * looks.TILE
                pen.rectangle((x + 1, y + 1, x + looks.TILE - 2, y + looks.TILE - 2), outline=BLOCKED)
    for x, y in entry["spots"]:
        pen.ellipse((x - 24, y - 40, x + 24, y), outline=SEAT, width=2)
    for x, y in entry["trainers"]:
        pen.ellipse((x - 6, y - 6, x + 6, y + 6), fill=TRAINER)


def panel(folder, entry, ground_class, marks):
    canvas = Image.new("RGBA", looks.SIZE, (*ground.REFERENCES[ground_class], 255))
    canvas.alpha_composite(opened(folder, entry["ground"].replace("{class}", ground_class)))
    for _, name, x, y in layers(entry, ground_class):
        canvas.alpha_composite(opened(folder, name), (x, y))
    if marks:
        mark(canvas, entry)
    labelled = Image.new("RGBA", (canvas.width, canvas.height + LABEL), FILL)
    labelled.paste(canvas, (0, LABEL))
    ImageDraw.Draw(labelled).text((4, 2), f"{entry['id']} on {ground_class}", fill=(255, 255, 255, 255))
    return labelled


def render(folder, entries, marks=False):
    width, height = looks.SIZE[0] + GAP, looks.SIZE[1] + LABEL + GAP
    sheet = Image.new("RGBA", (len(ground.CLASSES) * width + GAP, len(entries) * height + GAP), FILL)
    for row, entry in enumerate(entries):
        for col, ground_class in enumerate(ground.CLASSES):
            sheet.alpha_composite(panel(folder, entry, ground_class, marks), (GAP + col * width, GAP + row * height))
    return sheet.convert("RGB")
