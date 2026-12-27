import hashlib
import json
import shutil
from pathlib import Path

import numpy as np
from PIL import Image

TILE = 32
SHEET_FILE = "ets-v2.5.png"
STATE = Path.home() / ".local" / "state" / "pokecode"
CATALOG = Path(__file__).resolve().parent / "ets-v2.5.json"
KINDS = ("fill", "ground", "path", "water", "tallgrass", "flower", "detail", "tree", "treewall", "rock", "log", "cliff", "ledge", "bridge", "camp", "cinematic")
LAYERS = ("ground", "decor", "object")
MIN_PIECES = {"fill": 2, "ground": 4, "path": 4, "water": 1, "tallgrass": 1, "flower": 4, "detail": 3, "tree": 4, "treewall": 2, "rock": 2, "log": 2, "cliff": 2, "ledge": 1, "bridge": 2, "camp": 1, "cinematic": 1}
DRAW_ORDER = {layer: i for i, layer in enumerate(LAYERS)}
SOLID_ALPHA = 200
SOLID_COVERAGE = 0.25
MARKER_GREY_MIN = 600
MARKER_RED_MIN = 100


def sheet_path():
    return STATE / "tilesets" / SHEET_FILE


def digest(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def sync(source):
    dest = sheet_path()
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and digest(dest) == digest(source):
        return dest
    tmp = dest.with_suffix(".tmp")
    shutil.copyfile(source, tmp)
    tmp.replace(dest)
    return dest


def load_catalog(path=CATALOG):
    with open(path) as f:
        return json.load(f)


def open_sheet():
    path = sheet_path()
    if not path.exists():
        raise SystemExit(f"missing {path}: run view.py sync --source <ets-v2.5.png>")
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


def cleared(image, piece, stats):
    if not piece.get("clear"):
        return image
    out = image.copy()
    for j, i in np.argwhere(rect_view(stats.marker, piece["rect"])):
        out.paste((0, 0, 0, 0), (int(i) * TILE, int(j) * TILE, (int(i) + 1) * TILE, (int(j) + 1) * TILE))
    return out


def rect_view(grid, rect):
    col, row, w, h = rect
    return grid[row : row + h, col : col + w]


def blocked_tiles(piece, stats):
    _, _, w, h = piece["rect"]
    walk = piece["walk"]
    if walk == "free":
        return np.zeros((h, w), dtype=bool)
    if walk == "solid":
        return rect_view(stats.solid, piece["rect"]).copy()
    return np.array([[ch == "0" for ch in line] for line in walk], dtype=bool)


def rect_errors(piece, shape):
    rect = piece.get("rect")
    if not (isinstance(rect, list) and len(rect) == 4 and all(isinstance(n, int) for n in rect)):
        return ["rect must be four integers"]
    col, row, w, h = rect
    rows, cols = shape
    if w < 1 or h < 1 or col < 0 or row < 0 or col + w > cols or row + h > rows:
        return [f"rect {rect} outside the sheet"]
    return []


def walk_errors(piece):
    walk, (_, _, w, h) = piece.get("walk"), piece["rect"]
    if walk in ("free", "solid"):
        return []
    if not (isinstance(walk, list) and len(walk) == h and all(isinstance(s, str) and len(s) == w and set(s) <= {"0", "1"} for s in walk)):
        return [f"walk grid does not match the {w}x{h} rect"]
    return []


def content_errors(piece, stats):
    errors = []
    if rect_view(stats.marker, piece["rect"]).any() and not piece.get("clear"):
        errors.append("rect contains a marker tile")
    if piece["walk"] == "solid" and rect_view(stats.empty, piece["rect"]).any():
        errors.append("solid piece contains an empty tile")
    if piece["kind"] == "fill" and piece["walk"] != "free":
        errors.append("fill must be free")
    return errors


def pair_errors(value, name, low=1):
    ok = isinstance(value, list) and len(value) == 2 and all(isinstance(n, int) and n >= low for n in value)
    return [] if ok else [f"{name} must be two integers >= {low}"]


def piece_errors(piece, stats):
    errors = []
    for key in ("repeat", "stride"):
        if key in piece:
            errors += pair_errors(piece[key], key)
    if "clear" in piece and not isinstance(piece["clear"], bool):
        errors.append("clear must be true or false")
    if piece.get("kind") not in KINDS:
        errors.append(f"kind must be one of {KINDS}")
    if piece.get("layer") not in LAYERS:
        errors.append(f"layer must be one of {LAYERS}")
    if not (isinstance(piece.get("weight"), int) and piece["weight"] > 0):
        errors.append("weight must be a positive integer")
    errors += rect_errors(piece, stats.marker.shape)
    if errors:
        return errors
    errors += walk_errors(piece)
    return errors if errors else content_errors(piece, stats)


def validate(catalog, sheet, stats):
    errors = []
    info = catalog["sheet"]
    if info["file"] != SHEET_FILE:
        errors.append(f"sheet.file must be {SHEET_FILE}")
    if info["sha256"] != digest(sheet_path()):
        errors.append("sheet sha256 differs from the tileset copy")
    if (sheet.width, sheet.height) != (info["cols"] * info["tile"], info["rows"] * info["tile"]) or info["tile"] != TILE:
        errors.append("sheet size differs from cols x rows x tile")
    seen = set()
    counts = dict.fromkeys(KINDS, 0)
    for piece in catalog["pieces"]:
        pid = piece.get("id")
        if not isinstance(pid, str) or pid in seen:
            errors.append(f"{pid!r}: id missing or duplicated")
        seen.add(pid)
        errors += [f"{pid}: {e}" for e in piece_errors(piece, stats)]
        if piece.get("kind") in counts:
            counts[piece["kind"]] += 1
    errors += [f"kind {k}: {counts[k]} pieces, need {n}" for k, n in MIN_PIECES.items() if counts[k] < n]
    by_id = {p["id"]: p for p in catalog["pieces"] if "id" in p}
    for sample in catalog.get("samples", []):
        errors += sample_errors(sample, by_id)
    return errors


def expand(sample, pieces):
    for item in sample["items"]:
        piece = pieces[item["piece"]]
        _, _, w, h = piece["rect"]
        nx, ny = item.get("repeat", [1, 1])
        sx, sy = item.get("step", [w, h])
        col, row = item["at"]
        for j in range(ny):
            for i in range(nx):
                yield piece, col + i * sx, row + j * sy


def sample_errors(sample, pieces):
    sid = sample.get("id")
    errors = pair_errors([sample.get("cols"), sample.get("rows")], "cols/rows")
    if errors:
        return [f"{sid}: {e}" for e in errors]
    for item in sample.get("items", []):
        if item.get("piece") not in pieces:
            return [f"{sid}: unknown piece {item.get('piece')!r}"]
        errors += pair_errors(item.get("repeat", [1, 1]), "repeat")
        errors += pair_errors(item.get("step", [0, 0]), "step", 0)
        errors += pair_errors(item.get("at"), "at", 0)
    if errors:
        return [f"{sid}: {e}" for e in errors]
    for piece, col, row in expand(sample, pieces):
        _, _, w, h = piece["rect"]
        if col < 0 or row < 0 or col + w > sample["cols"] or row + h > sample["rows"]:
            errors.append(f"{sid}: {piece['id']} at [{col}, {row}] leaves the sample")
    return errors
