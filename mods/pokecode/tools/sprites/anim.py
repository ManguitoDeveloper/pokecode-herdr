import xml.etree.ElementTree as ET

from PIL import Image, ImageChops

from common import DENSITY, DIRECTIONS, half, png_bytes, scaled, webp_bytes, write_bytes
from icons import box_icon, write_icon

ANIMS = ("Walk", "Idle", "Sleep")
EXTRAS = ("Eat", "Pose", "Sit", "Rotate")
ATTACK = "Attack"
ATTACK_SOURCES = ("Attack", "Strike", "Shoot", "Charge", "Shake")
OPTIONAL = EXTRAS + (ATTACK,)
STEMS = {
    "Walk": "walk-{}",
    "Idle": "idle-{}",
    "Sleep": "sleep",
    "Eat": "eat-{}",
    "Pose": "pose-{}",
    "Sit": "sit-{}",
    "Rotate": "rotate-{}",
    "Attack": "attack-{}",
}
EXTRA_MARGIN = 12
SHADOW_COLOURS = {
    0: [(0, 255, 0)],
    1: [(0, 255, 0), (255, 0, 0)],
    2: [(0, 255, 0), (255, 0, 0), (0, 0, 255)],
}
SHADOW_ALPHA = 77
WHITE = (255, 255, 255)
BLACK = (0, 0, 0)
MAX_SIDE = 4096
MAX_CANVAS = 512
MAX_COPY_HOPS = 4
TICKS_PER_SECOND = 60


class SheetError(Exception):
    pass


def parse_anim_data(path):
    data = path.read_bytes()
    if b"<!DOCTYPE" in data or b"<!ENTITY" in data:
        raise SheetError("AnimData.xml declares entities")
    try:
        root = ET.fromstring(data)
        shadow_size = min(2, max(0, int(root.findtext("ShadowSize") or 0)))
        declared = {}
        for anim in root.iter("Anim"):
            declared[anim.findtext("Name")] = {
                "copy": anim.findtext("CopyOf"),
                "width": int(anim.findtext("FrameWidth") or 0),
                "height": int(anim.findtext("FrameHeight") or 0),
                "ticks": [int(item.text) for item in anim.iter("Duration")],
            }
    except (ET.ParseError, ValueError, TypeError) as error:
        raise SheetError(f"AnimData.xml: {error}") from error
    anims = {name: resolve_anim(declared, name) for name in ANIMS}
    for name in EXTRAS:
        try:
            anims[name] = resolve_anim(declared, name)
        except SheetError:
            continue
    attack = resolve_attack(declared)
    if attack is not None:
        anims[ATTACK] = attack
    return shadow_size, anims


def resolve_attack(declared):
    for name in ATTACK_SOURCES:
        try:
            return resolve_anim(declared, name)
        except SheetError:
            continue
    return None


def resolve_anim(declared, name):
    target = name
    for _ in range(MAX_COPY_HOPS):
        anim = declared.get(target)
        if anim is None:
            raise SheetError(f"AnimData.xml: no {target} anim")
        if not anim["copy"]:
            if not (anim["width"] and anim["height"] and anim["ticks"]):
                raise SheetError(f"AnimData.xml: {target} is incomplete")
            return {"target": target, **anim}
        target = anim["copy"]
    raise SheetError(f"AnimData.xml: {name} copies too deep")


def open_sheet(path):
    with Image.open(path) as image:
        if max(image.size) > MAX_SIDE:
            raise SheetError(f"{path.name}: larger than {MAX_SIDE}px")
        return image.convert("RGBA")


def colour_mask(image, colour):
    bands = image.split()
    mask = bands[3].point(lambda value: 255 if value == 255 else 0)
    for band, wanted in zip(bands, colour):
        mask = ImageChops.multiply(mask, band.point(lambda value, wanted=wanted: 255 if value == wanted else 0))
    return mask


def ground_layer(shadow, shadow_size):
    mask = Image.new("L", shadow.size, 0)
    for colour in SHADOW_COLOURS[shadow_size]:
        mask = ImageChops.lighter(mask, colour_mask(shadow, colour))
    layer = Image.new("RGBA", shadow.size, (0, 0, 0, 0))
    layer.paste((0, 0, 0, SHADOW_ALPHA), mask=mask)
    return layer


def anchor_of(shadow, width, height):
    box = colour_mask(shadow.crop((0, 0, width, height)), WHITE).getbbox()
    if box is None:
        raise SheetError("shadow sheet has no anchor pixel")
    return box[0], box[1]


def rows_for(sheet, anim, name):
    rows = sheet.height // anim["height"]
    if rows >= DIRECTIONS:
        return list(range(DIRECTIONS))
    if rows == 1:
        return [0] * DIRECTIONS
    raise SheetError(f"{name}: {rows} direction rows")


def load_anim(files, shadow_size, name, part="both"):
    anim = files[name]
    sheet = open_sheet(anim["sheet"])
    shadow = open_sheet(anim["shadow"])
    width, height, count = anim["width"], anim["height"], len(anim["ticks"])
    if shadow.size != sheet.size or sheet.width < count * width:
        raise SheetError(f"{name}: sheet does not match AnimData")
    ground = ground_layer(shadow, shadow_size)
    body = {"both": Image.alpha_composite(ground, sheet), "body": sheet, "ground": ground}[part]
    rows = rows_for(sheet, anim, name)
    if name == "Sleep":
        rows = rows[:1]
    frames = {row: [body.crop((i * width, row * height, (i + 1) * width, (row + 1) * height)) for i in range(count)] for row in set(rows)}
    return {
        "rows": rows,
        "frames": frames,
        "anchor": anchor_of(shadow, width, height),
        "millis": [max(1, round(ticks * 1000 / TICKS_PER_SECOND)) for ticks in anim["ticks"]],
    }


def canvas_box(loaded):
    left = top = right = bottom = None
    for item in loaded.values():
        ax, ay = item["anchor"]
        for frames in item["frames"].values():
            for frame in frames:
                box = frame.getbbox()
                if box is None:
                    continue
                values = (box[0] - ax, box[1] - ay, box[2] - ax, box[3] - ay)
                left, top = (values[0], values[1]) if left is None else (min(left, values[0]), min(top, values[1]))
                right, bottom = (values[2], values[3]) if right is None else (max(right, values[2]), max(bottom, values[3]))
    if left is None or right - left > MAX_CANVAS or bottom - top > MAX_CANVAS:
        raise SheetError("canvas is empty or too large")
    return left, top, right, bottom


def place(frames, anchor, box):
    ax, ay = anchor
    return [frame.crop((ax + box[0], ay + box[1], ax + box[2], ay + box[3])) for frame in frames]


def write_loop(out, stem, frames, millis):
    write_bytes(out / f"{stem}.webp", webp_bytes(frames, millis))
    write_bytes(out / f"{stem}@half.webp", webp_bytes([half(frame) for frame in frames], millis))


def write_still(out, stem, frame):
    write_bytes(out / f"{stem}.png", png_bytes(frame))
    write_bytes(out / f"{stem}@half.png", png_bytes(half(frame)))


def front_only(item):
    return {**item, "rows": [0] * DIRECTIONS, "frames": {0: item["frames"][item["rows"][0]]}}


def fit_extra(job, loaded, limit, name):
    try:
        item = front_only(load_anim(job["anims"], job["shadow_size"], name))
        box = canvas_box({**loaded, name: item})
    except SheetError:
        return None
    grew = (limit[0] - box[0], limit[1] - box[1], box[2] - limit[2], box[3] - limit[3])
    if max(grew) > EXTRA_MARGIN:
        return None
    return item


def cell_marks(path, anim, count, colour):
    sheet = open_sheet(path)
    marks = []
    for index in range(count):
        cell = sheet.crop((index * anim["width"], 0, (index + 1) * anim["width"], anim["height"]))
        box = colour_mask(cell, colour).getbbox()
        marks.append(None if box is None else (box[0], box[1]))
    return marks


def centre_of(frame):
    box = frame.getbbox() or (0, 0, 0, 0)
    return (box[0] + box[2]) // 2, (box[1] + box[3]) // 2


def marks_of(path, anim, frames, colour):
    found = cell_marks(path, anim, len(frames), colour) if path else []
    if found and None not in found:
        return found
    return None


def offsets_from(marks):
    return [(marks[0][0] - mark[0], marks[0][1] - mark[1]) for mark in marks]


def shifted(frames, shifts, pad):
    width, height = frames[0].size
    out = []
    for frame, (dx, dy) in zip(frames, shifts):
        canvas = Image.new("RGBA", (width + 2 * pad, height + 2 * pad), (0, 0, 0, 0))
        canvas.paste(frame, (pad + dx, pad + dy))
        out.append(canvas)
    return out


def load_attack(files, shadow_size):
    body = front_only(load_anim(files, shadow_size, ATTACK, "body"))
    ground = front_only(load_anim(files, shadow_size, ATTACK, "ground"))
    frames = body["frames"][0]
    anim = files[ATTACK]
    body_marks = marks_of(anim.get("offsets"), anim, frames, BLACK) or [centre_of(frame) for frame in frames]
    body_shifts = offsets_from(body_marks)
    ground_marks = marks_of(anim["shadow"], anim, frames, WHITE)
    ground_shifts = offsets_from(ground_marks) if ground_marks else body_shifts
    pad = max(max(abs(dx), abs(dy)) for dx, dy in body_shifts + ground_shifts)
    bodies = shifted(frames, body_shifts, pad)
    grounds = shifted(ground["frames"][0], ground_shifts, pad)
    merged = [Image.alpha_composite(under, over) for under, over in zip(grounds, bodies)]
    return {**body, "frames": {0: merged}, "anchor": (body["anchor"][0] + pad, body["anchor"][1] + pad)}


def fit_attack(job):
    if ATTACK not in job["anims"]:
        return None
    try:
        item = load_attack(job["anims"], job["shadow_size"])
        return item, canvas_box({ATTACK: item})
    except SheetError:
        return None


def write_anim(out, name, item, placed, factor):
    big = {row: [scaled(frame, factor) for frame in frames] for row, frames in placed.items()}
    stem_of = STEMS[name]
    for direction, row in enumerate(item["rows"]):
        stem = stem_of.format(direction)
        if name == "Sleep":
            write_loop(out, stem, big[row], item["millis"])
            write_still(out, "sleep", big[row][0])
        elif direction == item["rows"].index(row):
            write_loop(out, stem, big[row], item["millis"])
        if name == "Idle":
            write_still(out, f"still-{direction}", big[row][0])
    if name in ANIMS and name != "Sleep":
        write_repeats(out, stem_of, item["rows"])


def render(job):
    out = job["out"]
    loaded = {name: load_anim(job["anims"], job["shadow_size"], name) for name in ANIMS}
    limit = canvas_box(loaded)
    for name in EXTRAS:
        item = fit_extra(job, loaded, limit, name) if name in job["anims"] else None
        if item is not None:
            loaded[name] = item
    box = canvas_box(loaded)
    art = {}
    for name, item in loaded.items():
        art[name] = {row: place(frames, item["anchor"], box) for row, frames in item["frames"].items()}
        write_anim(out, name, item, art[name], job["scale"] * DENSITY)
    write_icon(out, box_icon(job["icon"], art["Idle"][loaded["Idle"]["rows"][0]][0]))
    anims = {name.lower(): {"dirs": len(set(loaded[name]["rows"])), "ms": sum(loaded[name]["millis"])} for name in EXTRAS if name in loaded}
    attack = write_attack(job)
    if attack is not None:
        anims[ATTACK.lower()] = attack
    return {
        "size": [(box[2] - box[0]) * job["scale"], (box[3] - box[1]) * job["scale"]],
        "anchor": [-box[0] * job["scale"], -box[1] * job["scale"]],
        "anims": anims,
    }


def write_attack(job):
    fitted = fit_attack(job)
    if fitted is None:
        return None
    item, box = fitted
    placed = {0: place(item["frames"][0], item["anchor"], box)}
    write_anim(job["out"], ATTACK, item, placed, job["scale"] * DENSITY)
    scale = job["scale"]
    return {
        "dirs": 1,
        "ms": sum(item["millis"]),
        "size": [(box[2] - box[0]) * scale, (box[3] - box[1]) * scale],
        "anchor": [-box[0] * scale, -box[1] * scale],
    }


def write_repeats(out, stem_of, rows):
    for direction, row in enumerate(rows):
        first = rows.index(row)
        if first == direction:
            continue
        for suffix in (".webp", "@half.webp"):
            source = out / f"{stem_of.format(first)}{suffix}"
            write_bytes(out / f"{stem_of.format(direction)}{suffix}", source.read_bytes())
