import argparse
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFont

import forest
import stamp
import terrain
from catalog import sheet as ets

BUILD = ets.STATE / "build" / "trees-v6"
SAMPLE_COLS = 16
SAMPLE_ROWS = 12
SAMPLE_DEPTHS = (10, 10, 8, 8, 6, 6, 4, 4)
SPRITE_SCALE = 2
STRIP_ROWS = 6
PAPER = (236, 236, 236)
INK = (20, 20, 20)
PAD = 8
HEADER = 18
PANEL_COLUMNS = 2
FONT = ImageFont.load_default(11)


def grass(kit, cols, rows):
    scene = stamp.Scene(kit, cols, rows)
    for y in range(0, rows, 2):
        for x in range(0, cols, 2):
            scene.put(terrain.GRASS, x, y)
    return scene


def wall_cells():
    cells = np.zeros((SAMPLE_ROWS, SAMPLE_COLS), dtype=bool)
    for k, depth in enumerate(SAMPLE_DEPTHS):
        cells[:depth, forest.COLUMN * k : forest.COLUMN * (k + 1)] = True
    return cells


def sample(kit, family, seed):
    scene = grass(kit, SAMPLE_COLS, SAMPLE_ROWS)
    forest.stamp(kit, scene, wall_cells(), random.Random(seed), kit.library.family(family))
    return scene.render().convert("RGBA")


def strip(kit, family):
    members = kit.library.family(family)
    backdrop = grass(kit, 4 * len(members) + 2, STRIP_ROWS).render().convert("RGBA")
    x = 0
    for member in members:
        tree = member.tree
        backdrop.alpha_composite(tree.image, (x, ets.TILE))
        ImageDraw.Draw(backdrop).text((x, 0), f"{tree.id} {member.weight}{'f' if member.foot else ''}", fill=INK, font=FONT)
        x += max(tree.image.width, 72) + 4
    cropped = backdrop.crop((0, 0, x, backdrop.height))
    return cropped.resize((cropped.width * SPRITE_SCALE, cropped.height * SPRITE_SCALE), Image.NEAREST)


def panel(kit, family, seed):
    left, right = sample(kit, family, seed), strip(kit, family)
    out = Image.new("RGB", (left.width + right.width + 3 * PAD, max(left.height, right.height) + HEADER + PAD), PAPER)
    ImageDraw.Draw(out).text((PAD, 2), family, fill=INK, font=FONT)
    out.paste(left.convert("RGB"), (PAD, HEADER))
    out.paste(right.convert("RGB"), (left.width + 2 * PAD, HEADER))
    return out


def contact(kit, seed):
    panels = [panel(kit, name, seed) for name in kit.library.catalog["families"]]
    width = max(p.width for p in panels)
    rows = -(-len(panels) // PANEL_COLUMNS)
    height = max(p.height for p in panels)
    out = Image.new("RGB", (width * PANEL_COLUMNS, height * rows), PAPER)
    for i, p in enumerate(panels):
        out.paste(p, ((i % PANEL_COLUMNS) * width, (i // PANEL_COLUMNS) * height))
    return out


def main():
    parser = argparse.ArgumentParser(prog="treesheet.py")
    parser.add_argument("--seed", type=int, default=1)
    parser.add_argument("--out", default=str(BUILD / "contact.png"))
    args = parser.parse_args()
    BUILD.mkdir(parents=True, exist_ok=True)
    contact(stamp.Kit(), args.seed).save(args.out)
    print(args.out)


if __name__ == "__main__":
    main()
