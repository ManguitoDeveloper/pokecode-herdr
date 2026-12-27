import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image

WIDTH = 768
HEIGHT = 576
FRAMES = 10
CLOSE_MS = 180
OPEN_MS = 220
RAMP = 6
MASKS = ("Battle", "battle2", "battle4", "Image4")


def load_levels(path):
    grey = Image.open(path).convert("RGB").convert("L")
    return np.asarray(grey.resize((WIDTH, HEIGHT), Image.BICUBIC), dtype=np.float32)


def cover(levels, progress):
    if progress <= 0:
        return np.zeros((HEIGHT, WIDTH, 4), dtype=np.uint8)
    reach = float(np.quantile(levels, progress)) + RAMP
    alpha = np.clip((reach - levels) / RAMP, 0.0, 1.0)
    return np.dstack([np.zeros((HEIGHT, WIDTH, 3), dtype=np.uint8), np.round(alpha * 255).astype(np.uint8)])


def progress_steps(direction, frames=FRAMES):
    if direction == "close":
        return [(index + 1) / frames for index in range(frames)]
    return [1 - (index + 1) / frames for index in range(frames)]


def render(levels, direction, frames=FRAMES):
    return [Image.fromarray(cover(levels, step)) for step in progress_steps(direction, frames)]


def save(images, path, duration_ms, frames=FRAMES):
    path.parent.mkdir(parents=True, exist_ok=True)
    each = max(1, round(duration_ms / frames))
    images[0].save(path, save_all=True, append_images=images[1:], duration=each, loop=1, lossless=True, quality=100, method=6, exact=True)


def build(source, out, masks=MASKS):
    written = []
    for name in masks:
        levels = load_levels(source / f"{name}.png")
        for direction, duration in (("close", CLOSE_MS), ("open", OPEN_MS)):
            path = out / f"{name.lower()}-{direction}.webp"
            save(render(levels, direction), path, duration)
            written.append(path)
    return written


def main(argv):
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("masks", nargs="*", default=list(MASKS))
    args = parser.parse_args(argv)
    for path in build(args.source, args.out, tuple(args.masks)):
        print(path, path.stat().st_size)


if __name__ == "__main__":
    main(sys.argv[1:])
