from collections import deque
from pathlib import Path

from PIL import Image

from anim import write_loop
from common import DENSITY, HAND, IBERIA, scaled, write_png_pair

HAND_SCALE = 1
ALPHA_CUT = 128
HALO_BRIGHTNESS = 200
SPLIT_WIDTH = 100
SPLIT_BAND = (0.3, 0.7)
TIP_COLUMNS = 3
MAX_SIDE = 4096
NEIGHBOURS = tuple((dx, dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1) if (dx, dy) != (0, 0))
EDGE = ((1, 0), (-1, 0), (0, 1), (0, -1))

STILL = None
DEFAULT_SET = "iberia"
IBERIA_FRAMES = {
    "point_1": "cursor_point_1",
    "point_2": "cursor_point_2",
    "grab": "cursor_grab",
    "fist": "cursor_fist",
    "gold_1": "cursor_point_1_q",
    "gold_2": "cursor_point_2_q",
}
IBERIA_POSES = {
    "idle": {"frames": ("point_1", "point_2"), "ms": 400, "anchor": "bottom"},
    "point": {"frames": ("point_1", "point_2"), "ms": 260, "anchor": "bottom"},
    "reach": {"frames": ("grab",), "ms": STILL, "anchor": "centre"},
    "grab": {"frames": ("grab", "fist"), "ms": 70, "anchor": "centre"},
    "hold": {"frames": ("fist",), "ms": STILL, "anchor": "centre"},
    "drop": {"frames": ("fist", "grab"), "ms": 105, "anchor": "centre"},
    "pet": {"frames": ("gold_1", "gold_2"), "ms": 260, "anchor": "centre"},
}
FRAMES = {"arch": 3, "flat": 4, "gun": 9, "loose": 18, "curl": 17, "fist": 22, "palm": 25}
SWAY = ((-3, 0), (0, 0), (3, 0), (0, 0))
POSES = {
    "idle": {"frames": ("palm",), "ms": STILL, "anchor": "top"},
    "point": {"frames": ("gun",), "ms": STILL, "anchor": "left"},
    "reach": {"frames": ("loose",), "ms": STILL, "anchor": "centre"},
    "grab": {"frames": ("loose", "curl", "fist"), "ms": 70, "anchor": "centre"},
    "hold": {"frames": ("fist",), "ms": STILL, "anchor": "centre"},
    "drop": {"frames": ("fist", "curl", "loose"), "ms": 70, "anchor": "centre"},
    "pet": {"frames": ("arch", "flat", "arch", "flat"), "ms": 140, "anchor": "centre", "shift": SWAY},
}


class HandError(Exception):
    pass


def sheet_path(config):
    chosen = config["hand"].get("sheet")
    if chosen:
        path = Path(chosen).expanduser()
        return path if path.is_absolute() else HAND / path
    found = sorted(HAND.glob("*.png")) if HAND.is_dir() else []
    if len(found) > 1:
        raise HandError(f"{len(found)} PNG files in {HAND}; keep one or set hand.sheet")
    return found[0] if found else None


def brightness(pixel):
    return (pixel[0] + pixel[1] + pixel[2]) // 3


def hardened(sheet):
    width, height = sheet.size
    source = sheet.load()
    out = Image.new("RGBA", sheet.size, (0, 0, 0, 0))
    target = out.load()
    for y in range(height):
        for x in range(width):
            pixel = source[x, y]
            if pixel[3] >= ALPHA_CUT:
                target[x, y] = (pixel[0], pixel[1], pixel[2], 255)
    halo = []
    for y in range(height):
        for x in range(width):
            if target[x, y][3] == 0 or source[x, y][3] == 255 or brightness(target[x, y]) < HALO_BRIGHTNESS:
                continue
            if any(not (0 <= x + dx < width and 0 <= y + dy < height) or target[x + dx, y + dy][3] == 0 for dx, dy in EDGE):
                halo.append((x, y))
    for point in halo:
        target[point] = (0, 0, 0, 0)
    return out


def labelled(sheet):
    width, height = sheet.size
    alpha = sheet.getchannel("A").load()
    seen = set()
    found = []
    for y in range(height):
        for x in range(width):
            if alpha[x, y] == 0 or (x, y) in seen:
                continue
            seen.add((x, y))
            queue = deque([(x, y)])
            points = []
            while queue:
                cx, cy = queue.popleft()
                points.append((cx, cy))
                for dx, dy in NEIGHBOURS:
                    point = (cx + dx, cy + dy)
                    if 0 <= point[0] < width and 0 <= point[1] < height and alpha[point] != 0 and point not in seen:
                        seen.add(point)
                        queue.append(point)
            found.append(points)
    return found


def span(points):
    xs = [point[0] for point in points]
    return min(xs), max(xs)


def split(points):
    low, high = span(points)
    if high - low + 1 <= SPLIT_WIDTH:
        return [points]
    columns = {}
    for x, _ in points:
        columns[x] = columns.get(x, 0) + 1
    start = low + int((high - low) * SPLIT_BAND[0])
    stop = low + int((high - low) * SPLIT_BAND[1])
    middle = (low + high) / 2
    cut = min(range(start, stop + 1), key=lambda x: (columns.get(x, 0), abs(x - middle)))
    return [[point for point in points if point[0] < cut], [point for point in points if point[0] >= cut]]


def sprites(sheet):
    parts = [part for points in labelled(sheet) if len(points) > 30 for part in split(points)]
    half = sheet.height / 2

    def key(points):
        ys = [point[1] for point in points]
        return (0 if (min(ys) + max(ys)) / 2 < half else 1, span(points)[0])

    pixels = sheet.load()
    ordered = sorted((part for part in parts if len(part) > 30), key=key)
    cut = []
    for points in ordered:
        xs = [point[0] for point in points]
        ys = [point[1] for point in points]
        box = (min(xs), min(ys), max(xs) + 1, max(ys) + 1)
        image = Image.new("RGBA", (box[2] - box[0], box[3] - box[1]), (0, 0, 0, 0))
        for x, y in points:
            image.putpixel((x - box[0], y - box[1]), pixels[x, y])
        cut.append(image)
    return cut


def edge_point(frame, edge):
    alpha = frame.getchannel("A")
    views = {
        "left": alpha,
        "top": alpha.transpose(Image.Transpose.TRANSPOSE),
        "bottom": alpha.transpose(Image.Transpose.FLIP_TOP_BOTTOM).transpose(Image.Transpose.TRANSPOSE),
    }
    pixels = views[edge].load()
    width, height = views[edge].size
    first = next(x for x in range(width) if any(pixels[x, y] for y in range(height)))
    rows = [y for x in range(first, min(width, first + TIP_COLUMNS)) for y in range(height) if pixels[x, y]]
    along = round(sum(rows) / len(rows))
    return {"left": (first, along), "top": (along, first), "bottom": (along, frame.height - 1 - first)}[edge]


def pose_frames(spec, cut):
    return [cut[FRAMES[name]] for name in spec["frames"]]


def compose(spec, frames):
    shifts = spec.get("shift") or [(0, 0)] * len(frames)
    reach = max(abs(shift[0]) for shift in shifts)
    lift = max(abs(shift[1]) for shift in shifts)
    width = max(frame.width for frame in frames) + 2 * reach
    height = max(frame.height for frame in frames) + 2 * lift
    width, height = width + width % 2, height + height % 2
    canvases = []
    for frame, (dx, dy) in zip(frames, shifts):
        canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        canvas.paste(frame, ((width - frame.width) // 2 + dx, (height - frame.height) // 2 + dy))
        canvases.append(canvas)
    return canvases


def hotspot_of(spec, frames, canvases):
    canvas, frame = canvases[0], frames[0]
    if spec["anchor"] == "centre":
        return [canvas.width // 2, canvas.height // 2]
    point = edge_point(frame, spec["anchor"])
    return [(canvas.width - frame.width) // 2 + point[0], (canvas.height - frame.height) // 2 + point[1]]


def write_pose(out, name, spec, canvases):
    factor = DENSITY * HAND_SCALE
    if spec["ms"] is None:
        write_png_pair(out / "hand", name, scaled(canvases[0], factor))
        return f"{name}.png"
    write_loop(out / "hand", name, [scaled(canvas, factor) for canvas in canvases], [spec["ms"]] * len(canvases))
    return f"{name}.webp"


def build(path, out):
    with Image.open(path) as opened:
        if max(opened.size) > MAX_SIDE:
            raise HandError(f"{path.name}: larger than {MAX_SIDE}px")
        rgba = opened.convert("RGBA")
    if rgba.getchannel("A").getextrema()[0] == 255:
        raise HandError(f"{path.name}: no transparent background")
    cut = sprites(hardened(rgba))
    needed = max(FRAMES.values()) + 1
    if len(cut) < needed:
        raise HandError(f"found {len(cut)} sprites in the sheet, need {needed}")
    poses = {}
    for name, spec in POSES.items():
        frames = pose_frames(spec, cut)
        canvases = compose(spec, frames)
        poses[name] = {
            "file": write_pose(out, name, spec, canvases),
            "size": [canvases[0].width * HAND_SCALE, canvases[0].height * HAND_SCALE],
            "hotspot": [value * HAND_SCALE for value in hotspot_of(spec, frames, canvases)],
            "ms": 0 if spec["ms"] is None else spec["ms"] * len(canvases),
        }
    return {"set": "crazy", "scale": HAND_SCALE, "poses": poses, "source": path.name}


def iberia_files(folder):
    found = {path.name.lower(): path for path in folder.iterdir() if path.suffix.lower() == ".png"}
    missing = [stem for stem in IBERIA_FRAMES.values() if f"{stem}.png" not in found]
    if missing:
        raise HandError(f"{folder}: missing {', '.join(missing)}")
    return {key: found[f"{stem}.png"] for key, stem in IBERIA_FRAMES.items()}


def union_box(frames):
    boxes = [frame.getchannel("A").getbbox() for frame in frames]
    if None in boxes:
        raise HandError("an Iberia cursor frame is empty")
    left, top = min(box[0] for box in boxes), min(box[1] for box in boxes)
    right, bottom = max(box[2] for box in boxes), max(box[3] for box in boxes)
    return left, top, right + (right - left) % 2, bottom + (bottom - top) % 2


def build_iberia(folder, out):
    images = {}
    for key, path in iberia_files(folder).items():
        with Image.open(path) as opened:
            if max(opened.size) > MAX_SIDE:
                raise HandError(f"{path.name}: larger than {MAX_SIDE}px")
            images[key] = opened.convert("RGBA")
    poses = {}
    for name, spec in IBERIA_POSES.items():
        frames = [images[key] for key in spec["frames"]]
        box = union_box(frames)
        canvases = [frame.crop(box) for frame in frames]
        poses[name] = {
            "file": write_pose(out, name, spec, canvases),
            "size": [canvases[0].width * HAND_SCALE, canvases[0].height * HAND_SCALE],
            "hotspot": [value * HAND_SCALE for value in hotspot_of(spec, canvases, canvases)],
            "ms": 0 if spec["ms"] is None else spec["ms"] * len(canvases),
        }
    return {"set": "iberia", "scale": HAND_SCALE, "poses": poses, "source": folder.name}


def build_crazy_set(config, out):
    path = sheet_path(config)
    return None if path is None else build(path, out)


def build_iberia_set(config, out):
    chosen = config["hand"].get("folder")
    folder = Path(chosen).expanduser() if chosen else IBERIA
    return build_iberia(folder, out) if folder.is_dir() else None


SETS = {"iberia": build_iberia_set, "crazy": build_crazy_set}


def build_set(config, out):
    wanted = config["hand"].get("set", DEFAULT_SET)
    if wanted not in SETS:
        raise HandError(f"unknown hand set {wanted}; use {' or '.join(SETS)}")
    return SETS[wanted](config, out)
