import json
import plistlib
import subprocess
import sys
from pathlib import Path

MDLS = "/usr/bin/mdls"
MDIMPORT = "/usr/bin/mdimport"
PLUTIL = "/usr/bin/plutil"
XATTR = "/usr/bin/xattr"
FROM_ATTR = "com.apple.metadata:kMDItemWhereFroms"
TAGS_FILE = "tags.json"
FIELDS = {
    "album": "kMDItemAlbum",
    "track": "kMDItemAudioTrackNumber",
    "duration": "kMDItemDurationSeconds",
    "title": "kMDItemTitle",
}
EMPTY = {"album": None, "track": None, "duration": None, "title": None, "froms": []}


def run(argv, data=None):
    done = subprocess.run(argv, input=data, capture_output=True, check=False)
    return done.stdout if done.returncode == 0 else b""


def text(value):
    if isinstance(value, str) and value.strip() != "":
        return value.strip()
    return None


def number(value, kind):
    try:
        return kind(value)
    except (TypeError, ValueError):
        return None


def clean(raw):
    froms = raw.get("kMDItemWhereFroms")
    urls = [item for item in froms if text(item)] if isinstance(froms, list) else []
    return {
        "album": text(raw.get(FIELDS["album"])),
        "track": number(raw.get(FIELDS["track"]), int),
        "duration": number(raw.get(FIELDS["duration"]), float),
        "title": text(raw.get(FIELDS["title"])),
        "froms": urls,
    }


def spotlight(path):
    argv = [MDLS, "-plist", "-"]
    for key in [*FIELDS.values(), "kMDItemWhereFroms"]:
        argv += ["-name", key]
    out = run([*argv, str(path)])
    if out == b"":
        return {}
    return {key: value for key, value in plistlib.loads(out).items() if value is not None}


def importer(path):
    out = run([MDIMPORT, "-t", "-d2", str(path)])
    _, found, tail = out.decode("utf-8", "replace").partition(" attributes returned\n")
    if not found:
        return {}
    converted = run([PLUTIL, "-convert", "json", "-o", "-", "-"], tail.encode("utf-8"))
    return json.loads(converted) if converted else {}


def attribute(path):
    hexed = run([XATTR, "-px", FROM_ATTR, str(path)])
    if hexed == b"":
        return []
    value = plistlib.loads(bytes.fromhex(hexed.decode("ascii")))
    return value if isinstance(value, list) else []


def read_tags(path, probes):
    tags = clean(probes["spotlight"](path))
    if all(tags[key] is None for key in FIELDS):
        found = clean(probes["importer"](path))
        tags = {**tags, **{key: found[key] for key in FIELDS}}
    if not tags["froms"]:
        tags["froms"] = clean({"kMDItemWhereFroms": probes["attribute"](path)})["froms"]
    return tags


def build(source, names, probes):
    return {name: read_tags(Path(source) / name, probes) for name in sorted(names)}


def serialise(tags):
    return json.dumps(tags, ensure_ascii=False, indent=1, sort_keys=True) + "\n"


def mp3_names(folder):
    return {path.name for path in Path(folder).glob("*.mp3")}


def coverage(tags):
    counts = {key: sum(1 for item in tags.values() if item[key] not in (None, [])) for key in EMPTY}
    return {"files": len(tags), **counts}


def main(argv):
    if len(argv) != 2:
        return 2
    source, target = argv
    wanted = mp3_names(target)
    present = mp3_names(source)
    probes = {"spotlight": spotlight, "importer": importer, "attribute": attribute}
    tags = build(source, wanted & present, probes)
    (Path(target) / TAGS_FILE).write_text(serialise(tags), encoding="utf-8")
    print(json.dumps({**coverage(tags), "unmatched": sorted(wanted - present)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
