from pathlib import Path

import numpy as np
from PIL import Image

TILE = 32
SHEET_FILE = "ets-v2.5.png"
KINDS = ("fill", "ground", "path", "water", "tallgrass", "flower", "detail", "tree", "treewall", "rock", "log", "cliff", "ledge", "bridge", "camp", "cinematic")
STATE = Path.home() / ".local" / "state" / "pokecode"
CATALOG = Path(__file__).resolve().parent / "ets-v2.5.json"
SOLID_ALPHA = 200
SOLID_COVERAGE = 0.25
MARKER_GREY_MIN = 600
MARKER_RED_MIN = 100


def sheet_path():
    return STATE / "tilesets" / SHEET_FILE


def open_sheet():
    path = sheet_path()
    if not path.exists():
        raise SystemExit(f"missing {path}: copy the tileset there")
    return Image.open(path).convert("RGBA")


class TileStats:
    def __init__(self, sheet):
        arr = np.asarray(sheet)
        rows, cols = arr.shape[0] // TILE, arr.shape[1] // TILE
        tiles = arr.reshape(rows, TILE, cols, TILE, 4).transpose(0, 2, 1, 3, 4)
        r, g, b, a = (tiles[..., i].astype(np.int16) for i in range(4))
        grey = ((r == 0x70) & (g == 0x70) & (b == 0x70)).sum(axis=(2, 3))
        red = ((r >= 78) & (r <= 92) & (g < 6) & (b < 6)).sum(axis=(2, 3))
        self.marker = (grey >= MARKER_GREY_MIN) & (red >= MARKER_RED_MIN)
        self.empty = (a == 0).all(axis=(2, 3))
        self.solid = (a >= SOLID_ALPHA).mean(axis=(2, 3)) >= SOLID_COVERAGE
