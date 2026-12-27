import argparse
import json
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
IBERIA_TOOLS = HERE.parent / "iberia"
if str(IBERIA_TOOLS) not in sys.path:
    sys.path.append(str(IBERIA_TOOLS))

import camp
import classify as cls
import review
import convert
import fixes
import merge
import xpdata

ROOT = xpdata.STATE / "b2w2"
SOURCE_DIR = ROOT / "src"
FIELD_DIR = merge.B2W2_DIR
MANIFEST = merge.MANIFESTS[merge.B2W2]
CAMP_FROM = HERE.parents[1] / "assets" / "field" / "maps.json"
PINS = HERE / "pins.json"


def read_shape(path):
    return camp.relative(json.loads(Path(path).read_text(encoding="utf-8"))["camp"])


def load_pins(path=PINS):
    return {int(route): tuple(spot) for route, spot in json.loads(Path(path).read_text(encoding="utf-8")).items()}


def sources(folder):
    return {convert.route_of(p): p for p in sorted(Path(folder).glob("Unova_Route_*.png"))}


def attempt(path, shape, samples, table=None, pins=None):
    rects = (table or {}).get(convert.route_of(path), ())
    pin = (pins or {}).get(convert.route_of(path))
    seen = convert.read(path)
    pixels = convert.cleaned(seen, rects)
    try:
        return pixels, convert.analyse(pixels, *samples, shape, rects, pin, seen), None
    except camp.NoCampSpot as error:
        return pixels, None, str(error)


def build(folder, shape, routes, out, samples, table=None, pins=None):
    out = Path(out)
    if out.exists():
        shutil.rmtree(out)
    found = sources(folder)
    entries, shots, failed = [], [], []
    for route in routes:
        pixels, result, error = attempt(found[route], shape, samples, table, pins)
        if result is None:
            failed.append((route, error))
            continue
        item, image = convert.emit(route, pixels, result, out)
        entries.append(item)
        shots.append((route, image, result.walk, result.camp))
        print(f"route {route}: {result.grid.cols}x{result.grid.rows} walkable {result.ratio:.1%} pockets blocked {result.pockets} camp {result.camp['rect']}")
    for route, error in failed:
        print(f"route {route}: rejected, {error}")
    (out / MANIFEST).write_text(json.dumps({"version": 1, "maps": entries}, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    return entries, shots, failed


def main():
    parser = argparse.ArgumentParser(prog="unova.py")
    parser.add_argument("--src", default=str(SOURCE_DIR))
    parser.add_argument("--out", default=str(FIELD_DIR))
    parser.add_argument("--camp-from", default=str(CAMP_FROM))
    parser.add_argument("--preview")
    parser.add_argument("--all", action="store_true")
    parser.add_argument("routes", nargs="*", type=int)
    args = parser.parse_args()
    picks = json.loads((HERE / "picks.json").read_text(encoding="utf-8"))["maps"]
    routes = args.routes or (sorted(sources(args.src)) if args.all else picks)
    entries, shots, _ = build(args.src, read_shape(args.camp_from), routes, args.out, cls.load_samples(), fixes.load(), load_pins())
    if args.preview:
        print(len(review.save_all(shots, args.preview)), args.preview)
    print(len(entries), args.out)


if __name__ == "__main__":
    sys.exit(main())
