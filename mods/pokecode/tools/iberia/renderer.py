from PIL import Image

import xptile
import xpdata

TILE = xptile.TILE
TILESET_COLUMNS = 8
BACKGROUND = (0, 0, 0, 255)


class Palette:
    def __init__(self, tileset, tileset_dir, autotile_dir):
        self.tileset = tileset
        self.sheet = self.open_sheet(tileset_dir)
        self.frames = [self.open_frame(autotile_dir, name) for name in tileset.autotiles[: xpdata.AUTOTILE_SLOTS]]
        self.cache = {}

    def open_sheet(self, folder):
        path = xpdata.find_image(folder, self.tileset.image)
        return Image.open(path).convert("RGBA") if path else None

    def open_frame(self, folder, name):
        path = xpdata.find_image(folder, name)
        if path is None:
            return None
        image = Image.open(path).convert("RGBA")
        return xptile.first_frame(image) if xptile.usable(image) else None

    @property
    def ready(self):
        return self.sheet is not None

    def autotile_slot(self, tile_id):
        slot = tile_id // xpdata.AUTOTILE_BASE - 1
        return slot if 0 <= slot < xpdata.AUTOTILE_SLOTS else None

    def build(self, tile_id):
        if tile_id >= xpdata.TILESET_BASE:
            index = tile_id - xpdata.TILESET_BASE
            col, row = index % TILESET_COLUMNS, index // TILESET_COLUMNS
            box = (col * TILE, row * TILE, (col + 1) * TILE, (row + 1) * TILE)
            if self.sheet is None or box[3] > self.sheet.height:
                return None
            return self.sheet.crop(box)
        slot = self.autotile_slot(tile_id)
        frame = self.frames[slot] if slot is not None else None
        if frame is None:
            return None
        return xptile.assemble(frame, tile_id % xpdata.AUTOTILE_BASE)

    def tile(self, tile_id):
        if tile_id not in self.cache:
            self.cache[tile_id] = self.build(tile_id)
        return self.cache[tile_id]


def render(palette, layers):
    depth, rows, cols = layers.shape
    base = Image.new("RGBA", (cols * TILE, rows * TILE), BACKGROUND)
    over = Image.new("RGBA", base.size, (0, 0, 0, 0))
    priorities = palette.tileset.priorities
    for z in range(depth):
        for y in range(rows):
            for x in range(cols):
                tile_id = int(layers[z, y, x])
                if tile_id == 0:
                    continue
                art = palette.tile(tile_id)
                if art is None:
                    continue
                spot = (x * TILE, y * TILE)
                base.alpha_composite(art, spot)
                if tile_id < len(priorities) and priorities[tile_id] > 0:
                    over.alpha_composite(art, spot)
    return base, over


def has_content(image):
    return image.getchannel("A").getbbox() is not None
