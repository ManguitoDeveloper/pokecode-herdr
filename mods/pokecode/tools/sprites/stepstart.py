import argparse
import hashlib
import io
import json
import os
import sys
from pathlib import Path

from PIL import Image, ImageSequence

import gait
from common import STATE, webp_bytes

HALF = "@half"


def read_walk(data):
    with Image.open(io.BytesIO(data)) as image:
        loop = image.info.get("loop", 0)
        frames = [frame.convert("RGBA").copy() for frame in ImageSequence.Iterator(image)]
    return frames, gait.anmf_durations(data), loop


def rotated(items, start):
    return items[start:] + items[:start]


def timeline(frames, durations):
    runs = []
    for frame, millis in zip(frames, durations):
        digest = hashlib.sha1(gait.frame_array(frame).tobytes()).hexdigest()
        if runs and runs[-1][0] == digest:
            runs[-1][1] += millis
        else:
            runs.append([digest, millis])
    return runs


def encode_rotated(data, start):
    frames, durations, loop = read_walk(data)
    if len(frames) != len(durations):
        raise ValueError(f"{len(frames)} frames but {len(durations)} durations")
    if start >= len(frames):
        raise ValueError(f"start {start} is past the {len(frames)} frames")
    frames, durations = rotated(frames, start), rotated(durations, start)
    out = webp_bytes(frames, durations, loop)
    written, written_durations, written_loop = read_walk(out)
    if written_loop != loop or timeline(written, written_durations) != timeline(frames, durations):
        raise ValueError("the rewritten file does not play like the rotated original")
    return out


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def write_atomic(path, data):
    temp = path.with_name(path.name + ".part")
    temp.write_bytes(data)
    os.replace(temp, path)


def rewrite(path, start):
    before = path.read_bytes()
    if start == 0:
        return None
    after = encode_rotated(before, start)
    write_atomic(path, after)
    return {"file": path, "start": start, "before": sha256(before), "after": sha256(after)}


def start_for(directory, direction, kind, suffix=""):
    walk = directory / f"walk-{direction}{suffix}.webp"
    still = directory / f"still-{direction}{suffix}.png"
    if not still.is_file():
        walk, still = directory / f"walk-{direction}.webp", directory / f"still-{direction}.png"
    return gait.start_of(gait.read_frames(walk), gait.read_still(still), kind)


def rotate_sprite(directory, kind):
    done = []
    for direction in gait.DIRECTIONS_OF[kind]:
        for suffix in ("", HALF):
            path = directory / f"walk-{direction}{suffix}.webp"
            if not path.is_file():
                continue
            record = rewrite(path, start_for(directory, direction, kind, suffix))
            if record:
                done.append(record)
    return done


def run(root, manifest):
    records = []
    for _, kind, directory in gait.sprites_of(root, manifest):
        records.extend(rotate_sprite(directory, kind))
    return records


def record_text(root, records):
    lines = ["# Step-start rewrite", "", f"{len(records)} files rewritten", "", "| file | start | before sha256 | after sha256 |", "| --- | --- | --- | --- |"]
    lines.extend(f"| {item['file'].relative_to(root)} | {item['start']} | {item['before']} | {item['after']} |" for item in records)
    return "\n".join(lines) + "\n"


def parse_args(argv):
    parser = argparse.ArgumentParser(description="Rotate every walk file to start on its first step frame")
    parser.add_argument("--sprites", type=Path, default=gait.SPRITES)
    parser.add_argument("--record", type=Path, default=STATE / "motion" / "STEPSTART.md")
    return parser.parse_args(argv)


def main(argv=None):
    args = parse_args(argv)
    manifest = json.loads((args.sprites / "manifest.json").read_text(encoding="utf-8"))
    records = run(args.sprites, manifest)
    args.record.parent.mkdir(parents=True, exist_ok=True)
    args.record.write_text(record_text(args.sprites, records), encoding="utf-8")
    print(f"{len(records)} walk files rewritten, record at {args.record}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
