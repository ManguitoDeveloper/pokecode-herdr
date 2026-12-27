from PIL import Image

BODY = 16
CLEAR = (0, 0, 0, 0)
NAMES = ("tl", "t", "tr", "l", "r", "bl", "b", "br")
SPEECH_SIZES = ((96, 48), (80, 48))
TALL_SPEECH = (80, 80)
SPEECH_BODY = (32, 16)
TALL_BODY = (32, 32)


class RuleError(ValueError):
    pass


def body_of(width, height):
    if (width, height) in SPEECH_SIZES:
        return (*SPEECH_BODY, BODY, BODY)
    if (width, height) == TALL_SPEECH:
        return (*TALL_BODY, BODY, BODY)
    return ((width - BODY) // 2, (height - BODY) // 2, BODY, BODY)


def scaled(box, scale):
    if any(value % scale for value in box):
        raise RuleError(f"the body {box} does not fall on whole pixels at 1/{scale}")
    return tuple(value // scale for value in box)


def parts_of(width, height, scale=1):
    x, y, w, h = scaled(body_of(width * scale, height * scale), scale)
    right = x + w
    bottom = y + h
    return {
        "body": (x, y, w, h),
        "tl": (0, 0, x, y),
        "t": (x, 0, w, y),
        "tr": (right, 0, width - right, y),
        "l": (0, y, x, h),
        "r": (right, y, width - right, h),
        "bl": (0, bottom, x, height - bottom),
        "b": (x, bottom, w, height - bottom),
        "br": (right, bottom, width - right, height - bottom),
    }


def edges_of(parts):
    return {"top": parts["t"][3], "right": parts["r"][2], "bottom": parts["b"][3], "left": parts["l"][2]}


def cropped(sheet, rect):
    x, y, w, h = rect
    return sheet.crop((x, y, x + w, y + h))


def tiled_into(canvas, tile, rect):
    x, y, w, h = rect
    if w <= 0 or h <= 0 or tile.width == 0 or tile.height == 0:
        return
    layer = Image.new("RGBA", (w, h), CLEAR)
    for top in range(0, h, tile.height):
        for left in range(0, w, tile.width):
            layer.paste(tile, (left, top))
    canvas.alpha_composite(layer, (x, y))


def draw_box(sheet, size, scale=1):
    sheet = sheet.convert("RGBA")
    parts = parts_of(*sheet.size, scale)
    width, height = size
    x, y, _, _ = parts["body"]
    right = parts["r"][2]
    bottom = parts["b"][3]
    inner = (x, y, width - x - right, height - y - bottom)
    canvas = Image.new("RGBA", size, CLEAR)
    tiled_into(canvas, cropped(sheet, parts["body"]), inner)
    for name, rect in (("t", (x, 0, inner[2], y)), ("l", (0, y, x, inner[3])), ("r", (width - right, y, right, inner[3])), ("b", (x, height - bottom, inner[2], bottom))):
        tiled_into(canvas, cropped(sheet, parts[name]), rect)
    for name, at in (("tl", (0, 0)), ("tr", (width - right, 0)), ("bl", (0, height - bottom)), ("br", (width - right, height - bottom))):
        canvas.alpha_composite(cropped(sheet, parts[name]), at)
    return canvas
