import json
import os
import tempfile
from pathlib import Path

import numpy as np

import camp
import grid
import xpdata

PATH = xpdata.STATE / "camps" / "overrides.json"
BORDER = camp.BORDER
REACH_MIN = 0.4
SHOWN = 3


class OverrideError(ValueError):
    pass


def key_of(entry):
    return Path(entry["file"]).stem


def read(path=PATH):
    path = Path(path)
    if not path.is_file():
        return {}
    try:
        table = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise OverrideError(f"{path} is not valid JSON: {error}") from error
    if not isinstance(table, dict):
        raise OverrideError(f"{path} must hold an object keyed by map")
    return table


def atomic_write(path, text):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    handle = tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, prefix=f"{path.name}.", suffix=".tmp", delete=False)
    try:
        with handle:
            handle.write(text)
        os.replace(handle.name, path)
    except BaseException:
        Path(handle.name).unlink(missing_ok=True)
        raise


def write(table, path=PATH):
    atomic_write(path, json.dumps(table, separators=(",", ":"), ensure_ascii=False, sort_keys=True))


def whole(value, label):
    if isinstance(value, bool) or not isinstance(value, int):
        raise OverrideError(f"{label} must be a whole number")
    return value


def point(value, label):
    if not isinstance(value, (list, tuple)) or len(value) != 2:
        raise OverrideError(f"{label} must be [x, y]")
    return [whole(value[0], label), whole(value[1], label)]


def open_walk(entry):
    return np.array([[cell == "1" for cell in line] for line in entry.get("open", entry["walk"])], dtype=bool)


def patched(walk, patches):
    result = walk.copy()
    rows, cols = result.shape
    inner = grid.frame(result.shape, BORDER)
    if not isinstance(patches, list):
        raise OverrideError("walk_patches must be a list of [x, y, 0|1]")
    for item in patches:
        if not isinstance(item, (list, tuple)) or len(item) != 3:
            raise OverrideError("each walk patch must be [x, y, 0|1]")
        x, y, state = (whole(v, "walk patch") for v in item)
        if state not in (0, 1):
            raise OverrideError(f"walk patch ({x}, {y}) state must be 0 or 1")
        if not (0 <= x < cols and 0 <= y < rows):
            raise OverrideError(f"walk patch ({x}, {y}) is outside the {cols}x{rows} map")
        if state and not inner[y, x]:
            raise OverrideError(f"walk patch ({x}, {y}) is inside the {BORDER}-tile map border")
        result[y, x] = bool(state)
    return result


def placed(entry, wanted):
    if not isinstance(wanted, dict):
        raise OverrideError("camp must be an object")
    shape = camp.relative(entry["camp"])
    rect = wanted.get("rect")
    if not isinstance(rect, (list, tuple)) or len(rect) != 4:
        raise OverrideError("camp.rect must be [x, y, width, height]")
    x, y, width, height = (whole(v, "camp.rect") for v in rect)
    if [width, height] != shape["size"]:
        raise OverrideError(f"camp.rect must be {shape['size'][0]}x{shape['size'][1]}, got {width}x{height}")
    result = camp.place(shape, x, y)
    if wanted.get("exit") is not None:
        result["exit"] = point(wanted["exit"], "camp.exit")
    return result


def blocked_report(walk, rect):
    x, y, width, height = rect
    cols, rows = walk.shape[1], walk.shape[0]
    if x < 0 or y < 0 or x + width > cols or y + height > rows:
        raise OverrideError(f"camp rect {rect} is outside the {cols}x{rows} map")
    window = walk[y : y + height, x : x + width]
    missing = np.argwhere(~window)
    if len(missing):
        first = ", ".join(f"({x + int(cx)}, {y + int(cy)})" for cy, cx in missing[:SHOWN])
        raise OverrideError(f"{len(missing)} of {width * height} camp tiles are blocked, first {first}")


def exit_report(camp_spot):
    x, y, width, height = camp_spot["rect"]
    ex, ey = camp_spot["exit"]
    if not (x <= ex < x + width and y <= ey < y + height):
        raise OverrideError(f"camp exit ({ex}, {ey}) must lie inside the camp rect")


def resolve(entry, override):
    if not isinstance(override, dict):
        raise OverrideError("override must be an object")
    walk = patched(open_walk(entry), override.get("walk_patches", []))
    wanted = override.get("camp")
    spot = entry["camp"] if wanted is None else placed(entry, wanted)
    exit_report(spot)
    blocked_report(walk, spot["rect"])
    reached = grid.flood(walk, tuple(spot["exit"]))
    total = int(walk.sum())
    if int(reached.sum()) < max(camp.CELLS_MIN, REACH_MIN * total):
        raise OverrideError(f"camp reaches only {int(reached.sum())} of {total} walkable tiles, open a path or move the camp")
    problems = camp.problems(reached, spot)
    if problems:
        raise OverrideError(problems[0])
    return reached, spot, total - int(reached.sum())


def lines(walk):
    return ["".join("1" if cell else "0" for cell in row) for row in walk]


def apply_entry(entry, table):
    override = table.get(key_of(entry))
    if override is not None:
        reached, spot, _ = resolve(entry, override)
        entry["walk"] = lines(reached)
        entry["camp"] = spot
    entry.pop("open", None)
    return override is not None
