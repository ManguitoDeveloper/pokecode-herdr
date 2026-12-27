import argparse
import json
import os
import statistics
import struct
import sys
from collections import Counter
from pathlib import Path

import numpy as np
from PIL import Image, ImageSequence

from common import MOD, STATE

SPRITES = MOD / "assets" / "sprites"
STRIDES = {"species": 32, "trainer": 48}
SPEEDS = (30, 60, 90)
STRIDE_FLAG = 0.2
DIRECTIONS_OF = {"species": tuple(range(8)), "trainer": (0, 2, 4, 6)}
DEFAULT_KEY = "default"
WORST = 12


def anmf_durations(data):
    found = []
    at = 12
    while at + 8 <= len(data):
        size = struct.unpack_from("<I", data, at + 4)[0]
        if data[at : at + 4] == b"ANMF":
            found.append(int.from_bytes(data[at + 8 + 12 : at + 8 + 15], "little"))
        at += 8 + size + (size % 2)
    return found


def frame_array(image):
    pixels = np.array(image.convert("RGBA"))
    pixels[pixels[..., 3] == 0] = 0
    return pixels


def read_frames(path):
    with Image.open(path) as image:
        return [frame_array(frame) for frame in ImageSequence.Iterator(image)]


def read_still(path):
    with Image.open(path) as image:
        return frame_array(image)


def distance(left, right):
    if left.shape != right.shape:
        return left.shape[0] * left.shape[1]
    return int((left != right).any(axis=2).sum())


def stance_of(frames, still, kind):
    gaps = [distance(frame, still) for frame in frames]
    if kind == "trainer":
        floor = min(gaps)
        return {index for index, gap in enumerate(gaps) if gap == floor}
    return {index for index, gap in enumerate(gaps) if gap == 0}


def start_of(frames, still, kind):
    stance = stance_of(frames, still, kind)
    return next((index for index in range(len(frames)) if index not in stance), 0)


def snap(raw, speeds=SPEEDS):
    return min(speeds, key=lambda speed: abs(speed - raw))


def stride_error(speed, ms, stride):
    return speed * ms / 1000 / stride - 1


def measure(directory, kind):
    per = {}
    for direction in DIRECTIONS_OF[kind]:
        walk = directory / f"walk-{direction}.webp"
        if not walk.is_file():
            continue
        durations = anmf_durations(walk.read_bytes())
        frames = read_frames(walk)
        if len(frames) != len(durations):
            raise ValueError(f"{walk}: {len(frames)} frames but {len(durations)} durations")
        per[direction] = {"ms": sum(durations), "frames": len(frames), "start": start_of(frames, read_still(directory / f"still-{direction}.png"), kind)}
    if not per:
        raise ValueError(f"{directory}: no walk files")
    first = per[min(per)]
    return {
        "ms": first["ms"],
        "frames": max(entry["frames"] for entry in per.values()),
        "start": max(entry["start"] for entry in per.values()),
        "starts": {str(direction): entry["start"] for direction, entry in per.items()},
        "spread": sorted({entry["ms"] for entry in per.values()} - {first["ms"]}),
    }


def judge(entry, kind):
    stride = STRIDES[kind]
    raw = stride * 1000 / entry["ms"]
    speed = snap(raw)
    return {**entry, "kind": kind, "stride": stride, "raw": round(raw, 2), "speed": speed, "error": round(stride_error(speed, entry["ms"], stride), 4)}


def sprites_of(root, manifest):
    found = [(key, "species", root / key) for key in sorted(manifest.get("species", {}))]
    roster = manifest["trainer"].get("roster", {})
    found.extend((key, "trainer", root / "trainer" / key) for key in sorted(roster) if roster[key].get("walker"))
    found.append((DEFAULT_KEY, "trainer", root / "trainer"))
    return found


def survey(root, manifest):
    return {key: judge(measure(directory, kind), kind) for key, kind, directory in sprites_of(root, manifest)}


def walk_entry(entry):
    return {"ms": entry["ms"], "frames": entry["frames"], "start": entry["start"]}


def with_walks(manifest, walks):
    out = json.loads(json.dumps(manifest))
    for key, entry in walks.items():
        if entry["kind"] == "species":
            out["species"][key]["walk"] = walk_entry(entry)
        elif key == DEFAULT_KEY:
            out["trainer"]["walk"] = walk_entry(entry)
        else:
            out["trainer"]["roster"][key]["walk"] = walk_entry(entry)
    return out


def write_manifest(path, manifest):
    text = json.dumps(manifest, separators=(",", ":")) + "\n"
    if path.is_file() and text == path.read_text(encoding="utf-8"):
        return False
    temp = path.with_name(path.name + ".part")
    temp.write_text(text, encoding="utf-8")
    os.replace(temp, path)
    return True


def manifest_walks(manifest):
    found = {key: entry["walk"] for key, entry in manifest.get("species", {}).items() if "walk" in entry}
    found.update({key: entry["walk"] for key, entry in manifest["trainer"].get("roster", {}).items() if "walk" in entry})
    if "walk" in manifest["trainer"]:
        found[DEFAULT_KEY] = manifest["trainer"]["walk"]
    return found


def carry_walks(manifest, previous):
    if not previous:
        return manifest
    kept = manifest_walks(previous)
    kinds = {key: kind for key, kind, _ in sprites_of(Path(), manifest)}
    return with_walks(manifest, {key: {**kept[key], "kind": kind} for key, kind in kinds.items() if key in kept})


def summarize(walks):
    out = {}
    for kind in STRIDES:
        rows = {key: entry for key, entry in walks.items() if entry["kind"] == kind}
        errors = [abs(entry["error"]) for entry in rows.values()]
        out[kind] = {
            "sprites": len(rows),
            "speeds": {str(speed): count for speed, count in sorted(Counter(entry["speed"] for entry in rows.values()).items())},
            "cycles": {str(ms): count for ms, count in sorted(Counter(entry["ms"] for entry in rows.values()).items())},
            "frames": {str(count): total for count, total in sorted(Counter(entry["frames"] for entry in rows.values()).items())},
            "starts": {str(start): count for start, count in sorted(Counter(entry["start"] for entry in rows.values()).items())},
            "errorMedian": round(statistics.median(errors), 4) if errors else 0,
            "errorMax": round(max(errors), 4) if errors else 0,
            "flagged": sum(1 for error in errors if error > STRIDE_FLAG),
            "directionsDisagree": sum(1 for entry in rows.values() if len(set(entry["starts"].values())) > 1),
            "cycleSpread": sum(1 for entry in rows.values() if entry["spread"]),
        }
    return out


def worst_of(walks):
    ranked = sorted(walks.items(), key=lambda item: (-abs(item[1]["error"]), item[0]))
    return [{"key": key, "kind": entry["kind"], "ms": entry["ms"], "speed": entry["speed"], "error": entry["error"]} for key, entry in ranked[:WORST]]


def write_report(out, walks):
    out.mkdir(parents=True, exist_ok=True)
    report = {"strides": STRIDES, "speeds": list(SPEEDS), "flag": STRIDE_FLAG, "summary": summarize(walks), "worst": worst_of(walks), "sprites": walks}
    path = out / "gait-report.json"
    path.write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8")
    return path, report


def parse_args(argv):
    parser = argparse.ArgumentParser(description="Measure every walk cycle, write the gait report and the manifest's walk entries")
    parser.add_argument("--sprites", type=Path, default=SPRITES)
    parser.add_argument("--out", type=Path, default=STATE / "motion")
    parser.add_argument("--no-manifest", action="store_true")
    return parser.parse_args(argv)


def main(argv=None):
    args = parse_args(argv)
    manifest_path = args.sprites / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    walks = survey(args.sprites, manifest)
    path, report = write_report(args.out, walks)
    print(json.dumps(report["summary"], indent=1))
    print(f"gait report at {path}")
    if not args.no_manifest:
        changed = write_manifest(manifest_path, with_walks(manifest, walks))
        print(f"manifest {'updated' if changed else 'unchanged'} at {manifest_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
