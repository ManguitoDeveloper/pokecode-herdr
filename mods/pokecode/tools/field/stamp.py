from collections import namedtuple

import numpy as np
from PIL import Image

import setpieces
import trees
from catalog import sheet as ets

Item = namedtuple("Item", "piece col row turn part")
Layer = namedtuple("Layer", "painter")

OVER_SOLID = 0.99
FLAT_RANK = {"ground": 0, "decor": 1}
RECOLOUR = {"stairs": {(200, 108, 108): (168, 120, 80), (178, 92, 92): (132, 90, 58)}}


def recoloured(image, pid):
    swaps = {old: new for prefix, table in RECOLOUR.items() if pid.startswith(prefix) for old, new in table.items()}
    if not swaps:
        return image
    pixels = np.asarray(image).copy()
    for old, new in swaps.items():
        pixels[(pixels[..., :3] == old).all(axis=-1), :3] = new
    return Image.fromarray(pixels)


class Kit:
    def __init__(self):
        self.sheet = ets.open_sheet()
        self.stats = ets.TileStats(self.sheet)
        catalog = ets.load_catalog()
        errors = ets.validate(catalog, self.sheet, self.stats)
        if errors:
            raise SystemExit("catalog invalid: " + "; ".join(errors))
        self.pieces = {p["id"]: p for p in catalog["pieces"]}
        setpieces.register(self)
        self._art = {}
        self._blocked = {}
        self._tiles = {}
        self._library = None
        self.runs = 0

    @property
    def library(self):
        if self._library is None:
            self._library = trees.Library(self.sheet)
        return self._library

    def register(self, image, flags, layer="object", kind="treewall"):
        pid = f"run-{self.runs}"
        self.runs += 1
        rows, cols = flags.shape
        self.pieces[pid] = {"id": pid, "kind": kind, "rect": [0, 0, cols, rows], "layer": layer, "walk": "solid", "weight": 1}
        self._art[(pid, 0, None)] = image
        self._blocked[(pid, 0)] = flags
        return pid

    def tile(self, key, image, layer="object"):
        if key not in self._tiles:
            self._tiles[key] = self.register(image, np.zeros((1, 1), dtype=bool), layer, "tile")
        return self._tiles[key]

    def foot(self, pid, turn=0, part=None):
        rows = self.span(pid, turn, part)[1]
        if part:
            return rows
        flagged = np.nonzero(self.blocked(pid, turn).any(axis=1))[0]
        return int(flagged.max()) + 1 if len(flagged) else rows

    def span(self, pid, turn=0, part=None):
        if part:
            return 1, 1
        piece = self.pieces[pid]
        _, _, w, h = piece["rect"]
        nx, ny = piece.get("repeat", [1, 1])
        return (h * ny, w * nx) if turn else (w * nx, h * ny)

    def art(self, pid, turn=0, part=None):
        key = (pid, turn, part)
        if key not in self._art:
            if part:
                whole = self.art(pid)
                i, j = part
                self._art[key] = whole.crop((i * ets.TILE, j * ets.TILE, (i + 1) * ets.TILE, (j + 1) * ets.TILE))
                return self._art[key]
            piece = self.pieces[pid]
            if piece.get("of"):
                self._art[key] = self.art(piece["of"], turn).transpose(Image.Transpose.FLIP_LEFT_RIGHT)
                return self._art[key]
            col, row, w, h = piece["rect"]
            source = self.library.source(piece["sheet"]) if piece.get("sheet") else self.sheet
            tile = recoloured(ets.cleared(source.crop((col * ets.TILE, row * ets.TILE, (col + w) * ets.TILE, (row + h) * ets.TILE)), piece, self.stats), pid)
            nx, ny = piece.get("repeat", [1, 1])
            out = Image.new("RGBA", (tile.width * nx, tile.height * ny))
            for j in range(ny):
                for i in range(nx):
                    out.paste(tile, (i * tile.width, j * tile.height))
            self._art[key] = out.transpose(Image.Transpose.ROTATE_90) if turn else out
        return self._art[key]

    def blocked(self, pid, turn=0, part=None):
        if part:
            return np.zeros((1, 1), dtype=bool)
        key = (pid, turn)
        if key not in self._blocked:
            piece = self.pieces[pid]
            nx, ny = piece.get("repeat", [1, 1])
            if piece.get("of"):
                self._blocked[key] = np.fliplr(self.blocked(piece["of"], turn))
                return self._blocked[key]
            flags = np.tile(ets.blocked_tiles(piece, self.stats), (ny, nx))
            self._blocked[key] = np.rot90(flags) if turn else flags
        return self._blocked[key]

    def choose(self, rng, ids):
        return rng.choices(ids, weights=[self.pieces[i]["weight"] for i in ids])[0]


def clip(col, row, w, h, cols, rows):
    c0, r0 = max(col, 0), max(row, 0)
    c1, r1 = min(col + w, cols), min(row + h, rows)
    return c0, r0, c1, r1


class Scene:
    def __init__(self, kit, cols, rows):
        self.kit = kit
        self.cols = cols
        self.rows = rows
        self.items = []
        self.extra = np.zeros((rows, cols), dtype=bool)
        self.open = np.zeros((rows, cols), dtype=bool)
        self.solid = np.zeros((rows, cols), dtype=bool)

    def put(self, pid, col, row, turn=0, part=None):
        self.items.append(Item(pid, col, row, turn, part))

    def put_layer(self, painter):
        self.items.append(Layer(painter))

    def painters(self):
        return [item.painter for item in self.items if isinstance(item, Layer)]

    def frames(self):
        return max([p.frames for p in self.painters()], default=1)

    def animated(self):
        cells = np.zeros((self.rows, self.cols), dtype=bool)
        for painter in self.painters():
            if painter.frames > 1:
                cells |= painter.cells
        return cells

    def is_flat(self, item):
        return isinstance(item, Layer) or self.kit.pieces[item.piece]["layer"] in FLAT_RANK

    def flat(self):
        def key(indexed):
            index, item = indexed
            rank = 0 if isinstance(item, Layer) else FLAT_RANK[self.kit.pieces[item.piece]["layer"]]
            return (rank, self.foot_of(item) if rank else 0, index)

        return [item for _, item in sorted((i for i in enumerate(self.items) if self.is_flat(i[1])), key=key)]

    def foot_of(self, item):
        if isinstance(item, Layer):
            return 0
        return item.row + self.kit.foot(item.piece, item.turn, item.part)

    def standing(self):
        found = [i for i in enumerate(self.items) if not self.is_flat(i[1])]
        return [item for _, item in sorted(found, key=lambda indexed: (self.foot_of(indexed[1]), indexed[1].col, indexed[0]))]

    def ordered(self):
        return self.flat() + self.standing()

    def render(self, frame=0):
        return self.compose(frame).convert("RGB")

    def compose(self, frame):
        canvas = Image.new("RGBA", (self.cols * ets.TILE, self.rows * ets.TILE))
        for item in self.ordered():
            if isinstance(item, Layer):
                item.painter.paint(canvas, frame)
                continue
            art = self.kit.art(item.piece, item.turn, item.part)
            x, y = item.col * ets.TILE, item.row * ets.TILE
            c0, r0, c1, r1 = clip(x, y, art.width, art.height, canvas.width, canvas.height)
            if c0 >= c1 or r0 >= r1:
                continue
            part = art.crop((c0 - x, r0 - y, c1 - x, r1 - y))
            canvas.alpha_composite(part, (c0, r0))
        return canvas

    def rise(self, item):
        if isinstance(item, Layer) or self.is_flat(item):
            return 0
        flagged = np.nonzero(self.kit.blocked(item.piece, item.turn, item.part).any(axis=1))[0]
        return int(flagged.min()) if len(flagged) else 0

    def over(self, frame=0):
        canvas = self.compose(frame)
        cover = np.zeros((canvas.height, canvas.width), dtype=np.float32)
        for item in self.standing():
            art = self.kit.art(item.piece, item.turn, item.part)
            x, y = item.col * ets.TILE, item.row * ets.TILE
            c0, r0, c1, r1 = clip(x, y, art.width, art.height, canvas.width, canvas.height)
            if c0 >= c1 or r0 >= r1:
                continue
            alpha = np.asarray(art.getchannel("A"), dtype=np.float32)[r0 - y : r1 - y, c0 - x : c1 - x] / 255
            high = np.zeros(alpha.shape, dtype=np.float32)
            high[: max(self.rise(item) * ets.TILE - (r0 - y), 0)] = 1
            cover[r0:r1, c0:c1] = cover[r0:r1, c0:c1] * (1 - alpha) + alpha * high
        out = np.asarray(canvas).copy()
        out[..., 3] = np.where(cover >= OVER_SOLID, 255, 0)
        return Image.fromarray(out)

    def blocked(self):
        grid = self.extra.copy()
        for item in self.items:
            if isinstance(item, Layer):
                continue
            flags = self.kit.blocked(item.piece, item.turn, item.part)
            h, w = flags.shape
            c0, r0, c1, r1 = clip(item.col, item.row, w, h, self.cols, self.rows)
            if c0 >= c1 or r0 >= r1:
                continue
            grid[r0:r1, c0:c1] |= flags[r0 - item.row : r1 - item.row, c0 - item.col : c1 - item.col]
        return (grid & ~self.open) | self.solid
