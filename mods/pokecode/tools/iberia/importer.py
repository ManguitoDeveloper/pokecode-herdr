import argparse
import json
import shutil
import sys
from pathlib import Path

from PIL import Image

import camp as camping
import pipeline
import preview
import renderer
import xpdata
import thumbs

HERE = Path(__file__).resolve().parent
FIELD_DIR = xpdata.IBERIA / "field"
MANIFEST = "iberia.json"
SOURCE = "iberia"
THEME = "iberia"


def walk_lines(walk):
    return ["".join("1" if cell else "0" for cell in row) for row in walk]


def half(image):
    return image.resize((image.width // 2, image.height // 2), Image.NEAREST)


def names(map_id):
    return {
        "file": f"iberia-{map_id}.png",
        "half": f"iberia-{map_id}@half.png",
        "over": f"iberia-{map_id}-over.png",
        "thumb": f"thumbs/iberia-{map_id}.png",
    }


def emit(resources, result, out):
    tile_map = result.map
    files = names(tile_map.id)
    base, over = renderer.render(resources.palette(tile_map.tileset_id), result.layers)
    base.convert("RGB").save(out / files["file"])
    half(base).convert("RGB").save(out / files["half"])
    thumbs.save(base, out / files["thumb"])
    entry = {
        "file": files["file"],
        "half": files["half"],
        "seed": tile_map.id,
        "theme": THEME,
        "walk": walk_lines(result.walk),
        "open": walk_lines(result.unsealed),
        "name": resources.title(tile_map.id),
        "source": SOURCE,
        "cols": tile_map.cols,
        "rows": tile_map.rows,
        "camp": result.camp,
        "thumb": files["thumb"],
    }
    if renderer.has_content(over):
        over.save(out / files["over"])
        half(over).save(out / f"iberia-{tile_map.id}-over@half.png")
        entry["over"] = files["over"]
    return entry


def build(resources, shape, ids, out):
    out = Path(out)
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    entries, report = [], []
    for map_id in ids:
        tile_map = resources.load(map_id)
        tileset = resources.tilesets[tile_map.tileset_id]
        result = pipeline.analyse(tile_map, tileset, shape)
        entries.append(emit(resources, result, out))
        report.append((map_id, resources.title(map_id), tileset.name, tile_map.cols, tile_map.rows, result))
    (out / MANIFEST).write_text(json.dumps({"version": 1, "maps": entries}, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    return entries, report


def previews(resources, report):
    shots = []
    for map_id, _, _, _, _, result in report:
        base, over = renderer.render(resources.palette(result.map.tileset_id), result.layers)
        base.alpha_composite(over)
        shots.append((base, result.walk, result.camp))
    return shots


def read_shape(path):
    camp = json.loads(Path(path).read_text(encoding="utf-8"))["camp"]
    return camping.relative(camp)


def main():
    parser = argparse.ArgumentParser(prog="importer.py")
    parser.add_argument("--out", default=str(FIELD_DIR))
    parser.add_argument("--camp-from", default=str(HERE.parents[1] / "assets" / "field" / "maps.json"))
    parser.add_argument("--root", default=str(xpdata.IBERIA))
    parser.add_argument("--preview")
    parser.add_argument("ids", nargs="*", type=int)
    args = parser.parse_args()
    picks = args.ids or json.loads((HERE / "picks.json").read_text(encoding="utf-8"))["maps"]
    resources = pipeline.Resources(args.root)
    entries, report = build(resources, read_shape(args.camp_from), picks, args.out)
    for map_id, title, tileset, cols, rows, result in report:
        print(f"iberia-{map_id}: {title} ({tileset}) {cols}x{rows} walkable {result.ratio:.1%} pockets blocked {result.pockets} edited {result.edited} camp {result.camp['rect']}")
    if args.preview:
        print(preview.crops(previews(resources, report), args.preview))
    print(len(entries), args.out)


if __name__ == "__main__":
    sys.exit(main())
