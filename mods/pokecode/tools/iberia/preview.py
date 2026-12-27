from PIL import Image, ImageDraw

import renderer

TILE = renderer.TILE
BLOCK_TINT = (255, 0, 0, 90)
CAMP_OUTLINE = (255, 255, 0, 255)
SLOT = (0, 200, 255, 255)
TRAINER = (255, 0, 255, 255)
EXIT = (0, 255, 0, 255)
WIDTH = 900


def annotate(image, walk, camp):
    layer = Image.new("RGBA", image.size)
    draw = ImageDraw.Draw(layer)
    rows, cols = walk.shape
    for y in range(rows):
        for x in range(cols):
            if not walk[y, x]:
                draw.rectangle([x * TILE, y * TILE, (x + 1) * TILE - 1, (y + 1) * TILE - 1], fill=BLOCK_TINT)
    x, y, w, h = camp["rect"]
    draw.rectangle([x * TILE, y * TILE, (x + w) * TILE - 1, (y + h) * TILE - 1], outline=CAMP_OUTLINE, width=4)
    for points, colour in ((camp["slots"], SLOT), (camp["trainers"], TRAINER), ([camp["exit"]], EXIT)):
        for px, py in points:
            draw.ellipse([px * TILE + 8, py * TILE + 8, px * TILE + 24, py * TILE + 24], fill=colour)
    shot = image.convert("RGBA")
    shot.alpha_composite(layer)
    return shot


def sheet(entries, path, columns=3):
    shots = []
    for image, walk, camp in entries:
        shot = annotate(image, walk, camp)
        height = round(shot.height * WIDTH / shot.width)
        shots.append(shot.resize((WIDTH, height), Image.LANCZOS))
    lines = -(-len(shots) // columns)
    row_heights = [max(s.height for s in shots[i * columns : (i + 1) * columns]) for i in range(lines)]
    page = Image.new("RGB", (WIDTH * columns, sum(row_heights)))
    top = 0
    for i, shot in enumerate(shots):
        page.paste(shot.convert("RGB"), ((i % columns) * WIDTH, top))
        if i % columns == columns - 1:
            top += row_heights[i // columns]
    page.save(path)
    return page.size


def crops(entries, path, columns=4, margin=8, width=520):
    shots = []
    for image, walk, camp in entries:
        shot = annotate(image, walk, camp)
        x, y, w, h = camp["rect"]
        box = (max(0, x - margin) * TILE, max(0, y - margin) * TILE, min(image.width // TILE, x + w + margin) * TILE, min(image.height // TILE, y + h + margin) * TILE)
        piece = shot.crop(box)
        shots.append(piece.resize((width, round(piece.height * width / piece.width)), Image.LANCZOS))
    height = max(s.height for s in shots)
    lines = -(-len(shots) // columns)
    page = Image.new("RGB", (width * columns, height * lines))
    for i, shot in enumerate(shots):
        page.paste(shot.convert("RGB"), ((i % columns) * width, (i // columns) * height))
    page.save(path)
    return page.size
