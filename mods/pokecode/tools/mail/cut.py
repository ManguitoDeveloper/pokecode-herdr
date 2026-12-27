import argparse
import json
import math
import re
from collections import Counter
from pathlib import Path

from PIL import Image, ImageChops

HERE = Path(__file__).resolve().parent
MOD = HERE.parents[1]
SOURCES = HERE / "sources"
OUT = MOD / "assets" / "ui" / "mail"
DATA = MOD / "shared" / "theme" / "paper" / "paper.data.js"
GENERATED = (DATA,)
NATIVE_WIDTH, NATIVE_HEIGHT = 256, 192
PITCH = 8
STRIP_PITCHES = 24
THUMB = (64, 48)
SCALES = (1, 2, 4, 6)
ID_BY_RECORD = {"AIR": "air", "b2w2-airmail-mirrored": "airmail-b2w2"}
SHEET_BY_ID = {
    "airmail-b2w2": "derived/airmail-mirrored.png",
    "music": "derived/music-base.png",
    "question": "derived/question-base.png",
}
OVERLAY_BY_ID = {
    "music": "derived/music-clef.png",
    "question": "derived/question-figure.png",
}
GROUP_BY_ID = {"air": "essentials"}
DEFAULT_GROUP = "b2w2"
MIN_CONTRAST = 4.5
ID_PATTERN = re.compile(r"[a-z0-9][a-z0-9-]*")
INK_PATTERN = re.compile(r"#[0-9a-f]{6}")


class MailError(Exception):
    pass


def halved(image):
    if image.size != (NATIVE_WIDTH * 2, NATIVE_HEIGHT * 2):
        raise MailError(f"the sheet is {image.width}x{image.height}, not 512x384")
    small = image.resize((NATIVE_WIDTH, NATIVE_HEIGHT), Image.NEAREST)
    doubled = small.resize(image.size, Image.NEAREST)
    if ImageChops.difference(doubled, image).getbbox(alpha_only=False) is not None:
        raise MailError("the sheet is not drawn at 2x")
    return small


def scaled(image, scale):
    if scale == 1:
        return image
    return image.resize((image.width * scale, image.height * scale), Image.NEAREST)


def luminance(rgb):
    def channel(value):
        unit = value / 255
        if unit <= 0.03928:
            return unit / 12.92
        return ((unit + 0.055) / 1.055) ** 2.4

    red, green, blue = (channel(value) for value in rgb[:3])
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue


def contrast(first, second):
    light, dark = sorted((luminance(first), luminance(second)), reverse=True)
    return (light + 0.05) / (dark + 0.05)


def hex_colour(text):
    return tuple(int(text[index : index + 2], 16) for index in (1, 3, 5))


def colour_hex(rgb):
    return "#%02x%02x%02x" % tuple(rgb[:3])


def paper_colour(sheet, top, step, left, right):
    pixels = sheet.load()
    counts = Counter()
    for y in range(top, top + step):
        if (y - top) % PITCH == PITCH - 1:
            continue
        for x in range(left, right):
            counts[pixels[x, y][:3]] += 1
    return counts.most_common(1)[0][0]


def record_id(record):
    identity = ID_BY_RECORD.get(record["id"]) or record["id"].removeprefix("b2w2-")
    if not ID_PATTERN.fullmatch(identity):
        raise MailError(f"{identity!r} is not a lowercase id of letters, digits and dashes")
    return identity


def load_records(sources=SOURCES):
    return json.loads((sources / "layouts.json").read_text())["layouts"]


def load_sheet(sources, identity):
    return Image.open(sources / SHEET_BY_ID.get(identity, f"{identity}.png")).convert("RGBA")


def load_overlay(sources, identity):
    name = OVERLAY_BY_ID.get(identity)
    if name is None:
        return None
    return halved(Image.open(sources / name).convert("RGBA"))


def repeating_copies(sheet, top, step, copies):
    band = sheet.crop((0, top, NATIVE_WIDTH, top + step))
    for index in range(1, copies):
        copy = sheet.crop((0, top + index * step, NATIVE_WIDTH, top + (index + 1) * step))
        if ImageChops.difference(copy, band).getbbox(alpha_only=False) is not None:
            return index
    return copies


def geometry(record, sheet):
    top = record["top"][1] // 2
    step = (record["band"][1] - record["band"][0]) // 2
    bottom = NATIVE_HEIGHT - record["bottom"][0] // 2
    copies = repeating_copies(sheet, top, step, (NATIVE_HEIGHT - bottom - top) // step)
    bottom = NATIVE_HEIGHT - top - copies * step
    return top, step, bottom, copies * step // PITCH


def pieces_of(sheet, top, step, bottom):
    strip = Image.new("RGBA", (NATIVE_WIDTH, step * math.ceil(STRIP_PITCHES * PITCH / step)))
    band = sheet.crop((0, top, NATIVE_WIDTH, top + step))
    for y in range(0, strip.height, step):
        strip.paste(band, (0, y))
    return {
        "top": sheet.crop((0, 0, NATIVE_WIDTH, top)),
        "band": band,
        "strip": strip,
        "bottom": sheet.crop((0, NATIVE_HEIGHT - bottom, NATIVE_WIDTH, NATIVE_HEIGHT)),
    }


def overlay_box(overlay):
    if overlay is None:
        return None
    box = overlay.getbbox()
    return {"x": box[0], "y": box[1], "width": box[2] - box[0], "height": box[3] - box[1]}


def composite(sheet, overlay):
    whole = sheet.copy()
    if overlay is not None:
        whole.alpha_composite(overlay)
    return whole


def cut_record(record, sources):
    identity = record_id(record)
    sheet = halved(load_sheet(sources, identity))
    overlay = load_overlay(sources, identity)
    top, step, bottom, natural = geometry(record, sheet)
    left, right = record["text"]["left"] // 2, record["text"]["right"] // 2
    paper = paper_colour(sheet, top, step, left, right)
    ink = record["ink"]
    if not INK_PATTERN.fullmatch(ink):
        raise MailError(f"{identity}: ink {ink!r} is not a lowercase #rrggbb colour")
    if contrast(hex_colour(ink), paper) < MIN_CONTRAST:
        raise MailError(f"{identity}: ink {ink} on paper {colour_hex(paper)} is under 4.5:1")
    pieces = pieces_of(sheet, top, step, bottom)
    box = overlay_box(overlay)
    if box is not None:
        pieces["overlay"] = overlay.crop((box["x"], box["y"], box["x"] + box["width"], box["y"] + box["height"]))
    row = {
        "id": identity,
        "label": record["label"],
        "group": GROUP_BY_ID.get(identity, DEFAULT_GROUP),
        "ink": ink,
        "paper": colour_hex(paper),
        "pitch": PITCH,
        "top": top,
        "step": step,
        "natural": natural,
        "bottom": bottom,
        "text": {"left": left, "right": right},
        "overlay": box,
    }
    return row, pieces, composite(sheet, overlay)


def overlay_text(box):
    if box is None:
        return "null"
    return "{ x: %d, y: %d, width: %d, height: %d }" % (box["x"], box["y"], box["width"], box["height"])


def quoted(text):
    return json.dumps(text, ensure_ascii=False)


def row_text(row, scales):
    lines = [
        f'    id: {quoted(row["id"])},',
        f'    label: {quoted(row["label"])},',
        f'    group: {quoted(row["group"])},',
        f'    ink: {quoted(row["ink"])},',
        f'    paper: {quoted(row["paper"])},',
        f'    pitch: {row["pitch"]},',
        f'    top: {row["top"]},',
        f'    step: {row["step"]},',
        f'    natural: {row["natural"]},',
        f'    bottom: {row["bottom"]},',
        f'    text: {{ left: {row["text"]["left"]}, right: {row["text"]["right"]} }},',
        f'    overlay: {overlay_text(row["overlay"])},',
        f'    scales: [{", ".join(str(scale) for scale in scales)}],',
    ]
    return "  {\n" + "\n".join(lines) + "\n  },"


def data_text(rows, scales):
    body = "\n".join(row_text(row, scales) for row in rows)
    return f"export const PAPERS = [\n{body}\n];\n"


def save_pieces(folder, pieces, whole, scales):
    folder.mkdir(parents=True, exist_ok=True)
    for name, image in pieces.items():
        for scale in scales:
            scaled(image, scale).save(folder / f"{name}@{scale}x.png", optimize=True)
    whole.resize(THUMB, Image.BOX).save(folder / "thumb@2x.png", optimize=True)


def build(sources=SOURCES, out=OUT, data=DATA, scales=SCALES):
    rows = []
    for record in load_records(sources):
        row, pieces, whole = cut_record(record, sources)
        folder = (out / row["id"]).resolve()
        if out.resolve() not in folder.parents:
            raise MailError(f"{row['id']}: the folder is outside {out}")
        save_pieces(folder, pieces, whole, scales)
        rows.append(row)
    data.write_text(data_text(rows, scales))
    return rows


def parse_scales(text):
    scales = tuple(int(part) for part in text.split(","))
    if 1 not in scales or 2 not in scales:
        raise argparse.ArgumentTypeError("scales must include 1 and 2")
    return scales


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--scales", type=parse_scales, default=SCALES)
    build(scales=parser.parse_args().scales)
