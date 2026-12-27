import argparse
import hashlib
import json
import os
import shutil
import sys
import time
from pathlib import Path

from PIL import Image, ImageDraw

IBERIA_TOOLS = Path(__file__).resolve().parents[1] / "iberia"
if str(IBERIA_TOOLS) not in sys.path:
    sys.path.append(str(IBERIA_TOOLS))

import campsite
import layout
import mask
import rules
import merge
import overlay
import stamp
from catalog import sheet as ets

MOD = Path(__file__).resolve().parents[2]
FIELD = MOD / "assets" / "field"
BUILD = ets.STATE / "build"
TRASH = ets.STATE / "trash"
PREVIEW_COLUMNS = 3
PREVIEW_WIDTH = 800
BLOCK_TINT = (255, 0, 0, 90)
CAMP_OUTLINE = (255, 255, 0, 255)
DEFAULT_CAMP = campsite.geometry(campsite.CAMP_RECT)


def read_config():
    with open(MOD / "config.json") as f:
        return json.load(f)["field"]


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def render(kit, cols, rows, density, seed, index):
    scene, camp, theme = layout.compose(kit, cols, rows, seed, index)
    image = scene.render()
    if density > 1:
        image = image.resize((image.width * density, image.height * density), Image.NEAREST)
    walk, pockets = mask.derive(scene.blocked(), camp)
    return image, walk, camp, theme, pockets, scene


def preview(entries, cols, rows):
    tile = PREVIEW_WIDTH // cols if PREVIEW_WIDTH % cols == 0 else PREVIEW_WIDTH / cols
    height = round(rows * tile)
    count = len(entries)
    sheet_rows = -(-count // PREVIEW_COLUMNS)
    sheet = Image.new("RGB", (PREVIEW_WIDTH * PREVIEW_COLUMNS, height * sheet_rows))
    for i, (image, walk, camp) in enumerate(entries):
        shot = image.resize((PREVIEW_WIDTH, height), Image.LANCZOS).convert("RGBA")
        layer = Image.new("RGBA", shot.size)
        draw = ImageDraw.Draw(layer)
        for row in range(rows):
            for col in range(cols):
                if not walk[row, col]:
                    draw.rectangle([col * tile, row * tile, (col + 1) * tile - 1, (row + 1) * tile - 1], fill=BLOCK_TINT)
        x, y, w, h = camp["rect"]
        draw.rectangle([x * tile, y * tile, (x + w) * tile - 1, (y + h) * tile - 1], outline=CAMP_OUTLINE, width=2)
        shot.alpha_composite(layer)
        sheet.paste(shot.convert("RGB"), ((i % PREVIEW_COLUMNS) * PREVIEW_WIDTH, (i // PREVIEW_COLUMNS) * height))
    return sheet


def listing(root):
    return sorted(p.relative_to(root) for p in Path(root).rglob("*") if p.is_file())


def same_tree(a, b):
    if listing(a) != listing(b):
        return False
    return all(digest(Path(a) / n) == digest(Path(b) / n) for n in listing(a))


def swap(fresh, stamp_name):
    if FIELD.exists():
        if same_tree(fresh, FIELD):
            shutil.rmtree(fresh)
            return "unchanged"
        TRASH.mkdir(parents=True, exist_ok=True)
        os.rename(FIELD, TRASH / f"field-{stamp_name}")
    os.rename(fresh, FIELD)
    return "swapped"


def scaled(image, density, num=1, den=1):
    return image.resize((image.width * density * num // den, image.height * density * num // den), Image.NEAREST)


def save_over(scene, n, fresh, density):
    over = scene.over()
    if over.getchannel("A").getbbox() is None:
        return {}
    scaled(over, density).save(fresh / f"map-{n}-over.png")
    scaled(over, density, 1, 2).save(fresh / f"map-{n}-over@half.png")
    return {"over": f"map-{n}-over.png"}


def build(count, seed, out_name):
    config = read_config()
    cols, rows, density = config["cols"], config["rows"], config["density"]
    kit = stamp.Kit()
    fresh = BUILD / out_name
    fresh.mkdir(parents=True, exist_ok=True)
    maps, previews, failed = [], [], False
    numbers = layout.map_numbers(count)
    for n in numbers:
        map_seed = seed + n
        try:
            image, walk, camp, theme, pockets, scene = render(kit, cols, rows, density, map_seed, n - 1)
        except rules.RuleError as error:
            print(f"map-{n}:", *(rules.describe(v) for v in error.found), sep="\n  ")
            failed = True
            continue
        problems = mask.problems(walk, camp, layout.walk_floor(n - 1))
        image.save(fresh / f"map-{n}.png")
        image.resize((image.width // 2, image.height // 2), Image.NEAREST).save(fresh / f"map-{n}@half.png")
        entry = {"file": f"map-{n}.png", "half": f"map-{n}@half.png", "seed": map_seed, "theme": theme, "walk": mask.lines(walk)}
        entry["name"] = layout.display_name(n - 1)
        if camp != DEFAULT_CAMP:
            entry["camp"] = camp
        waters = overlay.build(scene, n, fresh, density)
        if waters:
            entry["water"] = waters
        entry.update(save_over(scene, n, fresh, density))
        maps.append(entry)
        previews.append((image, walk, camp))
        print(f"map-{n}: {theme} seed {map_seed} walkable {walk.mean():.1%} pockets blocked {pockets} size {image.width}x{image.height}", *problems)
        failed = failed or bool(problems)
    crossed = layout.cross_errors(kit, cols, rows, numbers)
    if crossed:
        print("blueprints:", *(rules.describe(v) for v in crossed), sep="\n  ")
        failed = True
    payload = {"version": 2, "tile": ets.TILE, "cols": cols, "rows": rows, "density": density, "camp": DEFAULT_CAMP, "maps": maps}
    (fresh / "maps.json").write_text(json.dumps(payload, separators=(",", ":")))
    preview(previews, cols, rows).save(BUILD / "field-preview.png")
    return fresh, failed


def main():
    config = read_config()
    parser = argparse.ArgumentParser(prog="build.py")
    parser.add_argument("--count", type=int, default=None)
    parser.add_argument("--seed", type=int, default=config["seed"])
    args = parser.parse_args()
    stamp_name = time.strftime("%Y%m%d-%H%M%S")
    fresh, failed = build(args.count, args.seed, f"field-{stamp_name}")
    if failed:
        shutil.rmtree(fresh)
        sys.exit(1)
    refused = []

    def leave_out(error):
        refused.append(error)
        print(f"custom maps left out: {error}", file=sys.stderr)

    kept, added = merge.apply(fresh, on_bad=leave_out)
    print(f"generated {kept} imported {added}")
    print(swap(fresh, stamp_name), FIELD)
    for error in refused:
        print(f"WARNING: the sent maps are NOT in this build: {error}")


if __name__ == "__main__":
    main()
