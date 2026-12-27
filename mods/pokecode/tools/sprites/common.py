import hashlib
import io
import json
import os
import re
import shutil
import unicodedata
from pathlib import Path

from PIL import Image

MOD = Path(__file__).resolve().parents[2]
STATE = Path.home() / ".local" / "state" / "pokecode"
CACHE = STATE / "cache"
BUILD = STATE / "build"
TRASH = STATE / "trash"
TRAINERS = STATE / "trainers"
HAND = STATE / "hand"
IBERIA = STATE / "iberia" / "storage"
DENSITY = 2
DIRECTIONS = 8


def load_config():
    return json.loads((MOD / "config.json").read_text(encoding="utf-8"))


def normalize(name):
    folded = unicodedata.normalize("NFKD", str(name)).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "_", folded.lower()).strip("_")


def half(image):
    return image.resize((image.width // 2, image.height // 2), Image.NEAREST)


def scaled(image, factor):
    return image.resize((image.width * factor, image.height * factor), Image.NEAREST)


def png_bytes(image):
    out = io.BytesIO()
    image.save(out, "PNG", optimize=True)
    return out.getvalue()


def webp_bytes(frames, millis, loop=0):
    out = io.BytesIO()
    frames[0].save(out, "WEBP", save_all=True, append_images=frames[1:], duration=millis, loop=loop, lossless=True, quality=100, method=4)
    return out.getvalue()


def write_bytes(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def write_png_pair(directory, name, image):
    write_bytes(directory / f"{name}.png", png_bytes(image))
    write_bytes(directory / f"{name}@half.png", png_bytes(half(image)))


def sha256_of(*parts):
    digest = hashlib.sha256()
    for part in parts:
        digest.update(part if isinstance(part, bytes) else str(part).encode("utf-8"))
        digest.update(b"\0")
    return digest.hexdigest()


def link_tree(source, target):
    target.mkdir(parents=True, exist_ok=True)
    for item in source.iterdir():
        destination = target / item.name
        if item.is_dir():
            link_tree(item, destination)
            continue
        try:
            os.link(item, destination)
        except OSError:
            shutil.copy2(item, destination)


def same_file(left, right):
    if not (left.is_file() and right.is_file()):
        return False
    if left.stat().st_size != right.stat().st_size:
        return False
    return left.samefile(right) or left.read_bytes() == right.read_bytes()
