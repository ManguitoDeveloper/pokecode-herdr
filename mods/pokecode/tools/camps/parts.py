import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

HERE = Path(__file__).resolve().parent
for folder in (HERE.parent / "field", HERE.parent / "iberia"):
    if str(folder) not in sys.path:
        sys.path.insert(0, str(folder))

from catalog import sheet as ets

TILE = ets.TILE
SHADOW = (0, 0, 0, 51)
SOLID = 40
STRAY_SHARE = 0.012
TINTS = {"snow": ((214, 232, 244), 0.62)}
LEAFY = ("oak", "pine", "hedge-run", "hedge-block", "hedge-corner-tl", "hedge-top", "hedge-corner-tr", "hedge-left", "hedge-right", "hedge-corner-bl", "hedge-bottom", "hedge-corner-br", "topiary", "topiary-b", "berry-bush", "planter-tall", "flowerbed", "flowerbed-b", "garden-bed", "garden-bed-b")

SMOKE = ets.STATE / "iberia" / "characters" / "Humo.png"

PARTS = {
    "table-hex": {"rect": [5, 802, 3, 3], "foot": ["000", "000", "111"]},
    "umbrella-green": {"rect": [5, 814, 3, 3], "foot": ["111", "111", "101"], "top": 2},
    "umbrella-maroon": {"rect": [5, 817, 3, 3], "foot": ["111", "111", "101"], "top": 2},
    "umbrella-purple": {"rect": [5, 820, 3, 3], "foot": ["111", "111", "101"], "top": 2},
    "umbrella-olive": {"rect": [5, 823, 3, 3], "foot": ["111", "111", "101"], "top": 2},
    "umbrella-red": {"rect": [5, 826, 3, 3], "foot": ["111", "111", "101"], "top": 2},
    "lounge-pair": {"rect": [6, 829, 2, 2], "foot": ["00", "00"]},
    "table-round": {"rect": [5, 805, 1, 1], "foot": ["0"]},
    "bench-e": {"rect": [5, 581, 1, 2], "foot": ["0", "0"]},
    "bench-w": {"rect": [5, 583, 1, 2], "foot": ["0", "0"]},
    "bench-s": {"rect": [5, 585, 2, 2], "foot": ["11", "00"]},
    "lamp-teal": {"rect": [6, 581, 1, 4], "foot": ["1", "1", "1", "0"]},
    "lamp-white": {"rect": [7, 588, 1, 4], "foot": ["1", "1", "1", "0"]},
    "mailbox": {"rect": [7, 482, 1, 3], "foot": ["1", "0", "1"]},
    "noticeboard": {"rect": [2, 528, 2, 2], "foot": ["00", "00"]},
    "noticeboard-green": {"rect": [6, 514, 2, 2], "foot": ["00", "00"]},
    "barrel": {"rect": [7, 651, 1, 2], "foot": ["0", "0"]},
    "barrels": {"rect": [6, 650, 1, 3], "foot": ["1", "0", "0"]},
    "well": {"rect": [7, 649, 1, 2], "foot": ["1", "0"]},
    "flowerbed": {"rect": [0, 96, 4, 1], "foot": ["0000"]},
    "flowerbed-b": {"rect": [0, 97, 4, 1], "foot": ["0000"]},
    "berry-bush": {"rect": [4, 96, 1, 1], "foot": ["0"]},
    "planter-tall": {"rect": [5, 95, 1, 3], "foot": ["1", "0", "0"]},
    "pot-white": {"rect": [6, 96, 1, 2], "foot": ["1", "0"]},
    "pot-stool": {"rect": [7, 96, 1, 2], "foot": ["0", "0"]},
    "hedge-run": {"rect": [5, 91, 3, 2], "foot": ["111", "000"]},
    "hedge-block": {"rect": [5, 93, 1, 2], "foot": ["0", "0"]},
    "hedge-corner-tl": {"rect": [0, 92, 1, 1], "foot": ["0"]},
    "hedge-top": {"rect": [1, 92, 1, 1], "foot": ["0"]},
    "hedge-corner-tr": {"rect": [4, 92, 1, 1], "foot": ["0"]},
    "hedge-left": {"rect": [0, 93, 1, 1], "foot": ["0"]},
    "hedge-right": {"rect": [4, 93, 1, 1], "foot": ["0"]},
    "hedge-corner-bl": {"rect": [0, 95, 1, 1], "foot": ["0"]},
    "hedge-bottom": {"rect": [1, 95, 1, 1], "foot": ["0"]},
    "hedge-corner-br": {"rect": [4, 95, 1, 1], "foot": ["0"]},
    "topiary": {"rect": [6, 842, 2, 2], "foot": ["11", "00"]},
    "topiary-b": {"rect": [6, 844, 2, 2], "foot": ["11", "00"]},
    "fence-wood": {"rect": [0, 409, 6, 3], "foot": ["111111", "000000", "111111"]},
    "fence-wood-end": {"rect": [6, 409, 2, 3], "foot": ["11", "00", "11"]},
    "log-pile": {"rect": [5, 243, 3, 3], "foot": ["111", "000", "000"]},
    "log-post-a": {"rect": [3, 238, 1, 3], "foot": ["1", "1", "0"]},
    "log-post-b": {"rect": [7, 240, 1, 3], "foot": ["1", "1", "0"]},
    "log-lying-a": {"rect": [0, 244, 3, 1], "foot": ["000"]},
    "log-lying-b": {"rect": [0, 245, 3, 1], "foot": ["000"]},
    "twigs": {"rect": [3, 244, 2, 2], "foot": None},
    "cobble-pad": {"rect": [2, 396, 6, 4], "foot": None},
    "rock-mound": {"rect": [0, 279, 2, 3], "foot": ["11", "00", "00"]},
    "oak": {"rect": [2, 98, 4, 4], "foot": ["1111", "1111", "1111", "1001"], "top": 2},
    "pine": {"rect": [2, 102, 2, 6], "foot": ["11", "11", "11", "11", "11", "00"], "top": 3},
    "deck": {"rect": [0, 300, 3, 3], "foot": None},
    "pebbles-a": {"rect": [0, 33, 1, 1], "foot": None},
    "pebbles-b": {"rect": [1, 33, 1, 1], "foot": None},
    "stones": {"rect": [4, 75, 1, 1], "foot": None},
    "stone-big": {"rect": [4, 75, 1, 1], "box": [10, 1, 32, 15], "foot": None},
    "tuft-a": {"rect": [6, 85, 1, 1], "foot": None},
    "tuft-b": {"rect": [0, 86, 1, 1], "foot": None},
    "tuft-c": {"rect": [1, 86, 1, 1], "foot": None},
    "blossom-white": {"rect": [1, 85, 1, 1], "foot": None},
    "blossom-pink": {"rect": [0, 85, 1, 1], "foot": None},
    "blossom-red": {"rect": [2, 85, 1, 1], "foot": None},
    "blossom-yellow": {"rect": [7, 83, 1, 1], "foot": None},
    "brazier": {"rect": [0, 361, 1, 2], "sheet": "iberia/tilesets/Interior.png", "box": [0, 22, 32, 50], "foot": ["0", "0"], "keep": True},
    "brazier-flame": {"rect": [0, 361, 1, 2], "sheet": "iberia/tilesets/Interior.png", "box": [0, 0, 32, 22], "foot": None},
    "scorch": {"rect": [3, 863, 2, 3], "sheet": "iberia/tilesets/cinereo.png", "box": [0, 12, 60, 67], "foot": None},
    "hay-bale": {"rect": [5, 347, 2, 3], "sheet": "iberia/tilesets/Interior.png", "box": [4, 22, 60, 74], "foot": ["11", "00", "00"]},
    "table-set-parasol": {"rect": [3, 1190, 2, 3], "sheet": "iberia/tilesets/tileset.png", "box": [0, 0, 64, 96], "foot": ["00", "00", "00"]},
    "tent-green": {"rect": [4, 418, 4, 5], "sheet": "iberia/tilesets/DLC.png", "box": [4, 29, 123, 154], "foot": None},
    "cave-brown": {"rect": [0, 488, 3, 3], "sheet": "iberia/tilesets/DLC.png", "box": [0, 16, 80, 96], "foot": None},
    "cave-sand": {"rect": [4, 1199, 3, 3], "sheet": "iberia/tilesets/tileset.png", "box": [8, 0, 88, 80], "foot": None},
    "cabin-teal": {"clean": True, "rect": [0, 64, 5, 5], "sheet": "iberia/tilesets/DLC.png", "box": [0, 5, 131, 152], "foot": None},
    "cottage-orange": {"clean": True, "rect": [0, 206, 5, 6], "sheet": "iberia/tilesets/DLC.png", "box": [0, 25, 131, 179], "foot": None},
    "hut-thatch": {"rect": [0, 357, 5, 5], "sheet": "iberia/tilesets/Pamplona.png", "box": [0, 16, 134, 160], "foot": None},
    "cabana-red": {"rect": [0, 584, 2, 4], "sheet": "iberia/tilesets/DLC.png", "box": [0, 0, 64, 128], "foot": None},
    "cabana-green": {"rect": [2, 584, 2, 4], "sheet": "iberia/tilesets/DLC.png", "box": [0, 0, 64, 128], "foot": None},
    "cabana-yellow": {"rect": [4, 584, 2, 4], "sheet": "iberia/tilesets/DLC.png", "box": [0, 0, 64, 128], "foot": None},
    "cabana-blue": {"rect": [6, 584, 2, 4], "sheet": "iberia/tilesets/DLC.png", "box": [0, 0, 64, 128], "foot": None},
    "pavilion-green": {"rect": [0, 872, 4, 6], "sheet": "iberia/tilesets/DLC.png", "box": [0, 0, 128, 192], "foot": None},
    "pavilion-blue": {"rect": [4, 872, 4, 6], "sheet": "iberia/tilesets/DLC.png", "box": [0, 0, 128, 192], "foot": None},
    "gazebo-moorish": {"rect": [3, 15, 4, 7], "sheet": "iberia/tilesets/alhambratile.png", "box": [0, 0, 128, 224], "foot": None},
    "truck-food": {"rect": [2, 598, 6, 4], "sheet": "iberia/tilesets/canarias.png", "box": [0, 30, 162, 128], "foot": None},
    "truck-cargo": {"rect": [0, 18, 3, 3], "sheet": "iberia/tilesets/Pamplona.png", "box": [0, 26, 94, 96], "foot": None},
    "igloo": {"rect": [0, 683, 3, 3], "sheet": "iberia/tilesets/DLC.png", "box": [8, 13, 88, 93], "foot": None},
    "garden-bed": {"rect": [0, 829, 5, 6], "box": [30, 24, 144, 192], "foot": ["0000", "0000", "0000", "0000", "0000", "0000"]},
    "garden-bed-b": {"rect": [0, 835, 5, 6], "box": [16, 24, 131, 192], "foot": ["0000", "0000", "0000", "0000", "0000", "0000"]},
}


def tinted(image, ground_class):
    mix, amount = TINTS[ground_class]
    pixels = np.asarray(image).astype(np.float64).copy()
    red, green, blue = pixels[..., 0], pixels[..., 1], pixels[..., 2]
    leaf = (green > red + 6) & (green > blue + 6) & (pixels[..., 3] > 0)
    shade = (pixels[..., :3].sum(axis=2) / 3 / 255)[..., None]
    pixels[..., :3] = np.where(leaf[..., None], pixels[..., :3] * (1 - amount) + np.array(mix) * amount * (0.55 + 0.45 * shade), pixels[..., :3])
    return Image.fromarray(pixels.round().clip(0, 255).astype(np.uint8))


def without_strays(image):
    alpha = np.asarray(image)[..., 3] > 0
    labels, count = ndimage.label(alpha, structure=np.ones((3, 3)))
    if count < 2:
        return image
    sizes = ndimage.sum(alpha, labels, range(1, count + 1))
    keep = np.isin(labels, [index + 1 for index, size in enumerate(sizes) if size >= STRAY_SHARE * sizes.max()])
    pixels = np.asarray(image).copy()
    pixels[~keep] = 0
    return Image.fromarray(pixels)


class Sprite:
    def __init__(self, image, offset, blocked, top):
        self.image = image
        self.offset = offset
        self.blocked = blocked
        self.top = top


class Parts:
    def __init__(self, sheet=None, stats=None):
        self.sheet = sheet if sheet is not None else ets.open_sheet()
        self.stats = stats if stats is not None else ets.TileStats(self.sheet)
        self.others = {}
        self.cache = {}

    def source(self, name):
        file = PARTS[name].get("sheet")
        if file is None:
            return self.sheet, True
        if file not in self.others:
            self.others[file] = Image.open(ets.STATE / file).convert("RGBA")
        return self.others[file], False

    def box(self, name):
        spec = PARTS[name]
        col, row, w, h = spec["rect"]
        origin = (col * TILE, row * TILE)
        x0, y0, x1, y1 = spec.get("box", [0, 0, w * TILE, h * TILE])
        return origin, (x0, y0, x1, y1)

    def raw(self, name):
        spec = PARTS[name]
        col, row, w, h = spec["rect"]
        sheet, marked = self.source(name)
        image = sheet.crop((col * TILE, row * TILE, (col + w) * TILE, (row + h) * TILE)).copy()
        for j in range(h):
            for i in range(w):
                if marked and self.stats.marker[row + j, col + i]:
                    image.paste((0, 0, 0, 0), (i * TILE, j * TILE, (i + 1) * TILE, (j + 1) * TILE))
        _, box = self.box(name)
        clipped = Image.new("RGBA", image.size)
        clipped.paste(image.crop(box), box[:2])
        if spec.get("clean"):
            return without_strays(clipped)
        return clipped

    def variants(self, name, image):
        if name not in LEAFY:
            return {}
        return {ground_class: tinted(image, ground_class) for ground_class in TINTS}

    def trimmed(self, image):
        alpha = np.asarray(image)[..., 3]
        ys, xs = np.nonzero(alpha > 0)
        if len(xs) == 0:
            return image, (0, 0)
        box = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
        return image.crop(box), (box[0], box[1])

    def blocked(self, name):
        foot = PARTS[name]["foot"]
        if foot is None:
            return []
        return [(i, j) for j, line in enumerate(foot) for i, ch in enumerate(line) if ch == "0"]

    def sprite(self, name):
        if name not in self.cache:
            whole = self.raw(name)
            top = PARTS[name].get("top", 0) * TILE
            self.cache[name] = Sprite(whole, (0, 0), self.blocked(name), top)
        return self.cache[name]

    def pieces(self, name):
        sprite = self.sprite(name)
        width, height = sprite.image.size
        if sprite.top == 0:
            return [("body", sprite.image, 0)]
        cap = sprite.image.crop((0, 0, width, sprite.top))
        base = sprite.image.crop((0, sprite.top, width, height))
        return [("cap", cap, 0), ("body", base, sprite.top)]

    def trimmed_piece(self, name, kind):
        for label, image, dy in self.pieces(name):
            if label != kind:
                continue
            trimmed, (ox, oy) = self.trimmed(image)
            return trimmed, (ox, dy + oy)
        return None
