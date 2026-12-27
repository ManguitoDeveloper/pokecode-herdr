import argparse
import filecmp
import json
import shutil
import sys
from pathlib import Path

from PIL import Image

import custombundle
import overrides as camps
import thumbs
import xpdata

SOURCE_DIR = xpdata.IBERIA / "field"
B2W2_DIR = xpdata.STATE / "b2w2" / "field"
CUSTOM_DIR = xpdata.STATE / "custom" / "field"
MANIFEST = "iberia.json"
MANIFESTS = {"iberia": MANIFEST, "b2w2": "b2w2.json", "custom": custombundle.MANIFEST}
IBERIA = "iberia"
B2W2 = "b2w2"
CUSTOM = custombundle.SOURCE
GENERATED = "generated"


class MergeError(RuntimeError):
    pass


def title(text):
    spaced = str(text).replace("-", " ").replace("_", " ").strip()
    return spaced[:1].upper() + spaced[1:]


def half_of(name):
    path = Path(name)
    return str(path.with_name(f"{path.stem}@half{path.suffix}"))


def entry_files(entry):
    names = [entry["file"], entry["half"], entry["thumb"]]
    if entry.get("over"):
        names += [entry["over"], half_of(entry["over"])]
    return names


def decorate(field, entry):
    entry.setdefault("name", title(entry.get("theme") or Path(entry["file"]).stem))
    entry["source"] = GENERATED
    entry["thumb"] = f"thumbs/{Path(entry['file']).stem}.png"
    with Image.open(Path(field) / entry["file"]) as image:
        thumbs.save(image, Path(field) / entry["thumb"])


def adopt(field, source, entry):
    for name in entry_files(entry):
        origin = Path(source) / name
        if not origin.is_file():
            raise MergeError(f"{origin} is missing")
        target = Path(field) / name
        target.parent.mkdir(parents=True, exist_ok=True)
        if not (target.is_file() and filecmp.cmp(origin, target, shallow=False)):
            shutil.copyfile(origin, target)


def read_manifest(source, manifest=MANIFEST):
    path = Path(source) / manifest
    if not path.is_file():
        return []
    return json.loads(path.read_text(encoding="utf-8"))["maps"]


def read_source(name, folder, field):
    if name != CUSTOM:
        return read_manifest(folder, MANIFESTS[name])
    try:
        return custombundle.read(folder, field)
    except custombundle.BundleError as error:
        raise MergeError(str(error)) from error


def folders_for(source, extras):
    if source is None and extras is None:
        return {IBERIA: SOURCE_DIR, B2W2: B2W2_DIR, CUSTOM: CUSTOM_DIR}
    return {IBERIA: SOURCE_DIR if source is None else Path(source), **(extras or {})}


def table_path(source, extras, overrides_path):
    if overrides_path is not None:
        return Path(overrides_path)
    return camps.PATH if source is None and extras is None else None


def settle(entries, table):
    kept = 0
    for entry in entries:
        try:
            kept += camps.apply_entry(entry, table)
        except camps.OverrideError as error:
            entry.pop("open", None)
            print(f"override for {camps.key_of(entry)} skipped: {error}", file=sys.stderr)
    return kept


def gathered(folders, field, on_bad, keep):
    sources = []
    for name, folder in folders.items():
        if name in keep:
            sources.append((name, folder, None))
            continue
        try:
            sources.append((name, folder, read_source(name, folder, field)))
        except MergeError as error:
            if on_bad is None or name != CUSTOM:
                raise
            on_bad(error)
            sources.append((name, folder, None))
    return sources


def apply(field, source=None, extras=None, overrides_path=None, on_bad=None, keep=()):
    field = Path(field)
    folders = folders_for(source, extras)
    where = table_path(source, extras, overrides_path)
    table = {} if where is None else camps.read(where)
    path = field / "maps.json"
    payload = json.loads(path.read_text(encoding="utf-8"))
    kept = [entry for entry in payload["maps"] if entry.get("source") not in MANIFESTS]
    sources = gathered(folders, field, on_bad, keep)
    for entry in kept:
        decorate(field, entry)
    added, imported = [], 0
    for name, folder, found in sources:
        if found is None:
            added += [entry for entry in payload["maps"] if entry.get("source") == name]
            continue
        for entry in found:
            adopt(field, folder, entry)
        settle(found, table)
        added += found
        imported += len(found)
    payload["maps"] = kept + added
    camps.atomic_write(path, json.dumps(payload, separators=(",", ":"), ensure_ascii=False))
    return len(kept), imported


def main():
    parser = argparse.ArgumentParser(prog="merge.py")
    parser.add_argument("--field", required=True)
    parser.add_argument("--source")
    parser.add_argument("--b2w2")
    parser.add_argument("--custom")
    parser.add_argument("--overrides")
    args = parser.parse_args()
    extras = {name: Path(folder) for name, folder in ((B2W2, args.b2w2), (CUSTOM, args.custom)) if folder is not None}
    try:
        kept, added = apply(args.field, args.source, extras or None, args.overrides)
    except MergeError as error:
        print(error, file=sys.stderr)
        return 1
    print(f"generated {kept} imported {added} {args.field}")


if __name__ == "__main__":
    sys.exit(main())
