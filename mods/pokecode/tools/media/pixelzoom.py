import argparse
import os
import sys
from pathlib import Path

from PIL import Image, UnidentifiedImageError

FACTORS = (2, 3, 4, 6, 8)
MAX_SIDE = 1024


class Refused(Exception):
    pass


def zoom(source, out, factor):
    source = Path(source)
    out = Path(out)
    if factor not in FACTORS:
        raise Refused(f"factor must be one of {', '.join(map(str, FACTORS))}")
    if source.resolve() == out.resolve():
        raise Refused("output must differ from the source")
    if not out.parent.is_dir():
        raise Refused(f"{out.parent} is not a folder")
    try:
        with Image.open(source) as image:
            width, height = image.size
            if max(width, height) > MAX_SIDE:
                raise Refused(f"{width}x{height} exceeds {MAX_SIDE} px")
            scaled = image.convert("RGBA").resize((width * factor, height * factor), Image.Resampling.NEAREST)
    except (UnidentifiedImageError, OSError) as error:
        raise Refused(f"cannot read {source.name}: {error}") from error
    partial = out.with_name(f".{out.name}.partial")
    scaled.save(partial, format="PNG")
    os.replace(partial, out)
    return scaled.size


def main(argv=None):
    parser = argparse.ArgumentParser(description="Integer-scale an image with nearest-neighbour sampling")
    parser.add_argument("source", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("factor", type=int)
    args = parser.parse_args(argv)
    try:
        width, height = zoom(args.source, args.out, args.factor)
    except Refused as error:
        print(f"refused: {error}", file=sys.stderr)
        return 2
    print(f"{width}x{height}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
