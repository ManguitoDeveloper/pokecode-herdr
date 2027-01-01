import argparse
import hashlib
import json
import os
import shutil
import sys
import time
from pathlib import Path

from PIL import Image, ImageEnhance, ImageFilter, ImageSequence

ROOT = Path(__file__).resolve().parents[2]
CHUNK = 1024
FACTORS = (2, 3)
BLUR_RADIUS = 4
BLUR_BRIGHTNESS = 0.88
BLUR_SATURATION = 0.85
MAX_MB = 300
MIN_AGE_HOURS = 12
HARD_MB = 600
ACTIVE_HOURS = 2
CACHE_NAME = "levels"
PNG = {"compress_level": 1}
WEBP = {"lossless": True, "quality": 100, "method": 4, "exact": True}
FORMAT_OF = {".png": "PNG", ".webp": "WEBP"}
SAVE_OF = {"PNG": PNG, "WEBP": WEBP}


def clean_rel(rel):
    path = Path(os.path.normpath(rel))
    if path.is_absolute() or ".." in path.parts or str(path) == ".":
        raise ValueError(f"source must stay inside the mod folder: {rel}")
    return path


def source_path(root, rel):
    path = Path(root) / clean_rel(rel)
    if not path.is_file():
        raise ValueError(f"no such file: {rel}")
    return path


def stamp(path):
    info = Path(path).stat()
    return {"size": info.st_size, "mtime": info.st_mtime_ns // 1_000_000}


def cache_key(rel, source_stamp):
    text = f"{clean_rel(rel).as_posix()}\n{source_stamp['size']}\n{source_stamp['mtime']}"
    return hashlib.sha1(text.encode("utf-8")).hexdigest()[:12]


def grid(width, height, chunk=CHUNK):
    return -(-width // chunk), -(-height // chunk)


def chunk_box(col, row, width, height, chunk=CHUNK):
    x0, y0 = col * chunk, row * chunk
    return x0, y0, min(x0 + chunk, width), min(y0 + chunk, height)


def scaled_chunk(image, factor, box):
    x0, y0, x1, y1 = box
    source = (x0 / factor, y0 / factor, x1 / factor, y1 / factor)
    return image.resize((x1 - x0, y1 - y0), Image.NEAREST, box=source)


def staging_name(target):
    return target.with_name(f".{target.name}.tmp-{os.getpid()}")


def publish(staged, target):
    if target.is_dir():
        shutil.rmtree(target)
    os.replace(staged, target)


def output_format(out):
    suffix = Path(out).suffix.lower()
    if suffix not in FORMAT_OF:
        raise ValueError(f"unsupported output type: {out}")
    return FORMAT_OF[suffix]


def write_atomic(image, out, **options):
    out = Path(out)
    kind = output_format(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    staged = staging_name(out)
    image.save(staged, kind, **{**SAVE_OF[kind], **options})
    os.replace(staged, out)


def check_factor(factor):
    if factor not in FACTORS:
        raise ValueError(f"factor must be one of {FACTORS}")


def tree_files(path):
    if path.is_symlink() or path.is_file():
        yield path
        return
    for folder, _, names in os.walk(path, followlinks=False):
        for name in names:
            yield Path(folder) / name


def tree_bytes(path):
    return sum(item.lstat().st_size for item in tree_files(Path(path)))


def tree_recency(path):
    times = [max(info.st_atime, info.st_mtime) for info in (item.lstat() for item in tree_files(path))]
    return max([path.lstat().st_mtime, *times])


def scale_chunks(root, rel, factor, out, chunk=CHUNK):
    check_factor(factor)
    path = source_path(root, rel)
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    staged = staging_name(out)
    shutil.rmtree(staged, ignore_errors=True)
    staged.mkdir()
    with Image.open(path) as image:
        image.load()
        width, height = image.width * factor, image.height * factor
        cols, rows = grid(width, height, chunk)
        for row in range(rows):
            for col in range(cols):
                box = chunk_box(col, row, width, height, chunk)
                scaled_chunk(image, factor, box).save(staged / f"{col}-{row}.png", "PNG", **PNG)
    index = {"w": width, "h": height, "chunk": chunk, "cols": cols, "rows": rows, "src": stamp(path)}
    (staged / "index.json").write_text(json.dumps(index), encoding="utf-8")
    publish(staged, out)
    return {"out": str(out), "chunks": cols * rows, "bytes": tree_bytes(out)}


def scale_sprite(root, rel, factor, out):
    check_factor(factor)
    path = source_path(root, rel)
    frames, durations = [], []
    with Image.open(path) as image:
        loop = image.info.get("loop", 0)
        for frame in ImageSequence.Iterator(image):
            rgba = frame.convert("RGBA")
            durations.append(frame.info.get("duration", 0))
            frames.append(rgba.resize((rgba.width * factor, rgba.height * factor), Image.NEAREST))
    options = {}
    if len(frames) > 1:
        options = {"save_all": True, "append_images": frames[1:], "duration": durations, "loop": loop}
    write_atomic(frames[0], out, **options)
    return {"out": str(out), "frames": len(frames), "bytes": Path(out).stat().st_size}


def blur_size(width, height, level):
    return max(1, round(width * level / 4)), max(1, round(height * level / 4))


def blur_map(root, rel, level, out, over=None):
    if level <= 0:
        raise ValueError("level must be positive")
    with Image.open(source_path(root, rel)) as image:
        base = image.convert("RGBA")
    if over:
        with Image.open(source_path(root, over)) as layer:
            if layer.size != base.size:
                raise ValueError("over layer size differs from the map")
            base = Image.alpha_composite(base, layer.convert("RGBA"))
    small = base.convert("RGB").resize(blur_size(base.width, base.height, level), Image.BOX)
    soft = small.filter(ImageFilter.GaussianBlur(BLUR_RADIUS))
    soft = ImageEnhance.Brightness(soft).enhance(BLUR_BRIGHTNESS)
    soft = ImageEnhance.Color(soft).enhance(BLUR_SATURATION)
    write_atomic(soft, out)
    return {"out": str(out), "w": soft.width, "h": soft.height, "bytes": Path(out).stat().st_size}


def cache_units(cache):
    for first in sorted(cache.iterdir()):
        if first.is_symlink():
            continue
        if first.is_dir():
            yield from (second for second in sorted(first.iterdir()) if not second.is_symlink())
        else:
            yield first


def inside(path, cache):
    return os.path.realpath(path).startswith(str(cache) + os.sep)


def remove_unit(unit):
    if unit.is_dir():
        shutil.rmtree(unit)
        return
    unit.unlink()


def prune(cache, max_mb=MAX_MB, min_age_hours=MIN_AGE_HOURS, hard_mb=HARD_MB):
    cache = Path(os.path.realpath(cache))
    if not cache.is_dir() or cache.name != CACHE_NAME:
        raise ValueError(f"not a level cache folder: {cache}")
    units = [(tree_recency(unit), tree_bytes(unit), unit) for unit in cache_units(cache)]
    units.sort(key=lambda unit: unit[0])
    total = sum(size for _, size, _ in units)
    budget = int(max_mb * 1024 * 1024)
    ceiling = max(budget, int(hard_mb * 1024 * 1024))
    young = time.time() - min_age_hours * 3600
    active = time.time() - ACTIVE_HOURS * 3600
    removed = 0
    for recency, size, unit in units[:-1]:
        if total <= budget or (recency > young and (total <= ceiling or recency > active)):
            break
        if not inside(unit, cache):
            continue
        remove_unit(unit)
        total -= size
        removed += 1
    for first in cache.iterdir():
        if first.is_dir() and not first.is_symlink() and not any(first.iterdir()):
            first.rmdir()
    return {"removed": removed, "kept": len(units) - removed, "bytes": total}


def command_key(args):
    found = stamp(source_path(args.root, args.src))
    return {"key": cache_key(args.src, found), "src": found}


def command_scale(args):
    return scale_chunks(args.root, args.src, args.factor, args.out, args.chunk)


def command_sprite(args):
    return scale_sprite(args.root, args.src, args.factor, args.out)


def command_blur(args):
    return blur_map(args.root, args.src, args.level, args.out, args.over)


def command_prune(args):
    return prune(args.dir, args.max_mb, args.min_age_hours, args.hard_mb)


def parser():
    top = argparse.ArgumentParser(prog="levels.py")
    top.add_argument("--root", default=str(ROOT))
    sub = top.add_subparsers(dest="command", required=True)
    key = sub.add_parser("key")
    key.add_argument("--src", required=True)
    key.set_defaults(run=command_key)
    scale = sub.add_parser("scale")
    scale.add_argument("--src", required=True)
    scale.add_argument("--factor", type=int, choices=FACTORS, required=True)
    scale.add_argument("--out", required=True)
    scale.add_argument("--chunk", type=int, default=CHUNK)
    scale.set_defaults(run=command_scale)
    sprite = sub.add_parser("sprite")
    sprite.add_argument("--src", required=True)
    sprite.add_argument("--factor", type=int, choices=FACTORS, required=True)
    sprite.add_argument("--out", required=True)
    sprite.set_defaults(run=command_sprite)
    blur = sub.add_parser("blur")
    blur.add_argument("--src", required=True)
    blur.add_argument("--over")
    blur.add_argument("--level", type=float, required=True)
    blur.add_argument("--out", required=True)
    blur.set_defaults(run=command_blur)
    clean = sub.add_parser("prune")
    clean.add_argument("--dir", required=True)
    clean.add_argument("--max-mb", type=float, default=MAX_MB)
    clean.add_argument("--min-age-hours", type=float, default=MIN_AGE_HOURS)
    clean.add_argument("--hard-mb", type=float, default=HARD_MB)
    clean.set_defaults(run=command_prune)
    return top


def main(argv=None):
    args = parser().parse_args(argv)
    began = time.perf_counter()
    try:
        result = args.run(args)
    except (ValueError, OSError) as error:
        print(f"levels: {error}", file=sys.stderr)
        return 2
    result["ms"] = round((time.perf_counter() - began) * 1000)
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
