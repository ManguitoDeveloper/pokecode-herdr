import numpy as np
from PIL import Image

import autotile
from catalog import sheet as ets
from cells import dilate

AUTOTILES = ets.STATE / "iberia" / "autotiles"
FILES = {
    "agua": "agua.png",
    "playa": "playa.png",
    "deep": "Mar Oscuro.png",
    "sand": "Sendero Transparente.png",
    "beach": "Sendero Transparente.png",
    "pale": "Mancha Canarias.png",
    "moss": "Mancha Canarias.png",
    "straw": "Mancha Canarias.png",
    "dirt": "Sendero Monta_a.png",
    "mud": "camibosque.png",
    "tall": "hierbainvierno.png",
    "tallolive": "hierba.png",
    "dry": "hierbadesierto.png",
    "ash": "hierbavolc_nica.png",
    "slate": "sueloteide.png",
    "slate2": "sueloteide1.png",
    "pebble": "Sendero Monta_a.png",
    "olive": "camibosque.png",
    "cream": "Sendero Transparente.png",
    "lava": "lava.png",
    "lava-final": "Lava Final.png",
    "lava-orange": "B8Di70U.png",
    "agua-grey": "agua.png",
}
TRIMMED = ("playa",)
FRINGE = {
    (160, 162, 148): (150, 200, 110),
    (180, 173, 154): (170, 214, 122),
    (178, 185, 143): (176, 220, 128),
    (163, 170, 140): (160, 208, 118),
    (220, 196, 156): (205, 214, 130),
}
MEADOW = {
    "pale": {(103, 183, 95): (178, 240, 132), (111, 202, 103): (184, 243, 138), (119, 205, 112): (190, 245, 144), (142, 214, 135): (198, 249, 154), (160, 220, 154): (192, 247, 148)},
    "moss": {(103, 183, 95): (58, 138, 74), (111, 202, 103): (70, 154, 80), (119, 205, 112): (82, 166, 88), (142, 214, 135): (104, 182, 98), (160, 220, 154): (126, 198, 112)},
    "straw": {(103, 183, 95): (196, 226, 128), (111, 202, 103): (208, 236, 138), (119, 205, 112): (218, 242, 150), (142, 214, 135): (226, 246, 166), (160, 220, 154): (234, 250, 184)},
}
OPAQUE = ("moss", "straw")
RECOLOUR = {**MEADOW, "sand": FRINGE, "beach": {**FRINGE, (248, 223, 166): (252, 236, 184), (237, 210, 153): (243, 224, 170)}}
GREYED = ("agua-grey",)
BEIGE_REACH = 4
FRAME_MS = 270


def trim_sand(quarter):
    pixels = np.asarray(quarter).copy()
    sand = (pixels[..., 0] == pixels[..., 1]) & (pixels[..., 2] + 16 < pixels[..., 0])
    near = ~sand
    for _ in range(BEIGE_REACH):
        near = dilate(near)
    pixels[sand & ~near, 3] = 0
    return Image.fromarray(pixels)


def greyed(pixels):
    brown = (pixels[..., 3] > 0) & (pixels[..., 0] > pixels[..., 2] + 16) & (pixels[..., 0] >= pixels[..., 1])
    light = pixels[..., :3].astype(float).mean(axis=-1)
    pixels[brown, 0] = (light[brown] * 0.92).astype(np.uint8)
    pixels[brown, 1] = light[brown].astype(np.uint8)
    pixels[brown, 2] = np.minimum(light[brown] * 1.18, 255).astype(np.uint8)
    return pixels


def recoloured(image, name):
    pixels = np.asarray(image).copy()
    if name in GREYED:
        return Image.fromarray(greyed(pixels))
    for old, new in RECOLOUR.get(name, {}).items():
        pixels[(pixels[..., :3] == old).all(axis=-1), :3] = new
    return Image.fromarray(pixels)


class Autotile:
    def __init__(self, name):
        path = AUTOTILES / FILES[name]
        if not path.is_file():
            raise SystemExit(f"missing {path}: copy the Iberia autotile there")
        self.image = recoloured(Image.open(path).convert("RGBA"), name)
        if self.image.height != autotile.FRAME_HEIGHT or self.image.width % autotile.FRAME_WIDTH:
            raise SystemExit(f"{path} is not an RPG Maker XP autotile strip")
        self.frames = self.image.width // autotile.FRAME_WIDTH
        self.trimmed = name in TRIMMED
        self._tiles = {}

    def tile(self, frame, mask):
        key = (frame % self.frames, autotile.pattern(mask))
        if key not in self._tiles:
            self._tiles[key] = self.assemble(*key)
        return self._tiles[key]

    def assemble(self, frame, index):
        tile = Image.new("RGBA", (ets.TILE, ets.TILE))
        half = ets.TILE // 2
        for slot, number in enumerate(autotile.PATTERNS[index]):
            col, row = autotile.cell_xy(number)
            x, y = frame * autotile.FRAME_WIDTH + col * autotile.CELL, row * autotile.CELL
            quarter = self.image.crop((x, y, x + autotile.CELL, y + autotile.CELL))
            if self.trimmed and autotile.cell_kind(number) == autotile.OUTER:
                quarter = trim_sand(quarter)
            tile.paste(quarter, ((slot % 2) * half, (slot // 2) * half))
        return tile
