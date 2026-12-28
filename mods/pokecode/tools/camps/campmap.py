import argparse
import hashlib
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import campread
import builtin
import gridsheet
import kits
import looks
import mapkit
import parts

from custombundle import BundleError

MOD = Path(__file__).resolve().parents[2]
CAMPS = kits.CAMPS


def built(staging, look, library):
    try:
        return kits.build_kit(staging, mapkit.MapKit(look, library))
    except SystemExit as error:
        raise BundleError(f"camp-{look.id}: {error}") from error


def files_of(value):
    if isinstance(value, dict):
        return {name for item in value.values() for name in files_of(item)}
    if isinstance(value, list):
        return {name for item in value for name in files_of(item)}
    if isinstance(value, str) and value.startswith(f"{CAMPS}/") and "{" not in value:
        return {value}
    return set()


def halved(name):
    path = Path(name)
    return str(path.with_name(f"{path.stem}@half{path.suffix}"))


def prune(field, old, entries):
    for name in files_of(old) - files_of(entries):
        for stale in (name, halved(name)):
            (field / stale).unlink(missing_ok=True)


def placement(mod):
    for mode in ("build", "check"):
        result = subprocess.run(["node", str(mod / "tools" / "camps" / "placement.mjs"), mode], capture_output=True, text=True)
        if result.returncode != 0:
            raise BundleError(f"placement {mode} failed: {result.stderr.strip()}")


def write_field(mod, staging, fresh):
    field = mod / "assets" / "field"
    old = kits.entries_of(field)
    entries = {**old, **fresh}
    shutil.copytree(staging / CAMPS, field / CAMPS, dirs_exist_ok=True)
    data = kits.sheet_data(list(entries.values()))
    kits.write_json(field / CAMPS / "kits.json", data)
    kits.write_json(field / kits.GROUNDS, kits.classes_for(mod))
    prune(field, [old[ident] for ident in fresh if ident in old], data["kits"])


def apply(mod, staging, fresh, place=placement):
    field = mod / "assets" / "field"
    with tempfile.TemporaryDirectory() as keep:
        saved, grounds = Path(keep) / CAMPS, field / kits.GROUNDS
        shutil.copytree(field / CAMPS, saved)
        before = grounds.read_bytes()
        try:
            write_field(mod, staging, fresh)
            place(mod)
        except BaseException:
            shutil.rmtree(field / CAMPS)
            shutil.copytree(saved, field / CAMPS)
            grounds.write_bytes(before)
            raise


def recorded(source, held, digest):
    return held.get("origin") == "owner" and source.is_file() and hashlib.sha256(source.read_bytes()).hexdigest() == digest


def keep_owners(found, sources):
    held = builtin.read_index(sources)["camps"]
    for look in found:
        key, kept = f"camp-{look.id}", held.get(look.id, {})
        if look.drawing["origin"] == "owner" and not recorded(sources / f"{key}.json", kept, look.drawing["sha256"]):
            raise BundleError(f"{key}: your edit is not recorded in {sources}, so a later layout could replace it: run builtin.py first")
        builtin.guard(sources, kept, key, look.drawing["origin"])


def run(args):
    bundle, mod, table = Path(args.bundle).resolve(), Path(args.mod).resolve(), Path(args.looks)
    found = campread.read(bundle, table, args.only)
    library = parts.Parts()
    with tempfile.TemporaryDirectory() as folder:
        staging = Path(folder)
        fresh = {look.id: built(staging, look, library) for look in found}
        if args.sheet and fresh:
            gridsheet.render(staging, list(fresh.values()), args.marks).save(args.sheet)
        if fresh and not args.check:
            keep_owners(found, Path(args.sources) if args.sources else mod.parents[1] / "map-sources")
            apply(mod, staging, fresh)
    return sorted(fresh)


def main(argv=None):
    parser = argparse.ArgumentParser(prog="campmap.py", description="Turn the camps of a map bundle into camp kits")
    parser.add_argument("bundle")
    parser.add_argument("--mod", default=str(MOD))
    parser.add_argument("--looks", default=str(looks.TABLE))
    parser.add_argument("--sources")
    parser.add_argument("--only", nargs="+")
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--sheet")
    parser.add_argument("--marks", action="store_true")
    args = parser.parse_args(argv)
    try:
        names = run(args)
    except BundleError as error:
        print(f"Blocked: {error}", file=sys.stderr)
        return 1
    print(f"{'checked' if args.check else 'camps'} {len(names)}: {' '.join(names)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
