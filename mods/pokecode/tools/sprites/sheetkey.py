from PIL import Image, ImageChops, ImageDraw

TOLERANCE = 12
OPAQUE = 250
FILLED = 128
VIVID = 60


def corner_colour(image):
    last_x, last_y = image.width - 1, image.height - 1
    corners = [image.getpixel(point) for point in ((0, 0), (last_x, 0), (0, last_y), (last_x, last_y))]
    first = corners[0]
    if any(corner[3] < OPAQUE for corner in corners):
        return None
    if any(max(abs(a - b) for a, b in zip(corner[:3], first[:3])) > TOLERANCE for corner in corners):
        return None
    return first[:3]


def background_mask(image, colour):
    gap = ImageChops.difference(image.convert("RGB"), Image.new("RGB", image.size, colour))
    red, green, blue = gap.split()
    worst = ImageChops.lighter(ImageChops.lighter(red, green), blue)
    return worst.point(lambda value: 255 if value <= TOLERANCE else 0)


def border_points(size):
    width, height = size
    for x in range(width):
        yield x, 0
        yield x, height - 1
    for y in range(height):
        yield 0, y
        yield width - 1, y


def connected(mask):
    for point in border_points(mask.size):
        if mask.getpixel(point) == 255:
            ImageDraw.floodfill(mask, point, FILLED)
    return mask.point(lambda value: 0 if value == FILLED else 255)


def key(image):
    colour = corner_colour(image)
    if colour is None:
        return image, None
    mask = background_mask(image, colour)
    if max(colour) - min(colour) >= VIVID:
        kept = mask.point(lambda value: 0 if value else 255)
    else:
        kept = connected(mask)
    result = image.copy()
    result.putalpha(ImageChops.multiply(image.getchannel("A"), kept))
    return result, colour
