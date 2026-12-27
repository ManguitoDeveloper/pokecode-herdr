import argparse
import json
import sys
from pathlib import Path

import roster
import trainer
import trainer_overrides
from common import CACHE, MOD, STATE, half, scaled, webp_bytes, write_bytes

FRAME_MS = 200
NAME = "walk-{direction}"
ROSTER = STATE / "roster"


def usable_sheet(ident, folder):
    chosen = trainer_overrides.find(ident)
    if chosen is not None and chosen.sheet is not None:
        return roster.read_override_sheet(chosen, ident), chosen.sheet.name
    if chosen is not None and chosen.default_walker:
        return None
    for path, _, _ in roster.sheets_in(folder, roster.SHEET_PICKS.get(ident)):
        try:
            sheet = roster.prepared(roster.read_rgba(path), path.name)
            roster.window_of(roster.complete(roster.sheet_cells(sheet, path.name), path.name))
        except ValueError:
            continue
        return sheet, path.name
    return None


def columns_of(sheet, label):
    columns = []
    for column in range(trainer.COLS):
        try:
            columns.append(roster.complete(roster.sheet_cells(sheet, label, column), label))
        except ValueError:
            columns.append(columns[0])
    return columns


def walk_frames(sheet, label, window=None):
    columns = columns_of(sheet, label)
    window = window or roster.window_of(columns[0])
    frames = {}
    for direction, row in trainer.ROW_OF_DIRECTION.items():
        frames[direction] = [scaled(cells[roster.FACING_NAMES[row]].crop(window), 2) for cells in columns]
    return frames


def default_frames():
    sheet = trainer.default_sheet()
    frames = {}
    for direction, row in trainer.ROW_OF_DIRECTION.items():
        left, top, right, bottom = trainer.WINDOW
        width, height = sheet.width // trainer.COLS, sheet.height // len(trainer.FACINGS)
        frames[direction] = [scaled(sheet.crop((col * width + left, row * height + top, col * width + right, row * height + bottom)), 2) for col in range(trainer.COLS)]
    return frames


def write_walks(frames, directory):
    for direction, images in frames.items():
        name = NAME.format(direction=direction)
        write_bytes(directory / f"{name}.webp", webp_bytes(images, FRAME_MS))
        write_bytes(directory / f"{name}@half.webp", webp_bytes([half(image) for image in images], FRAME_MS))


def build(source, out, only=None):
    done = 0
    index = roster.read_index(ROSTER)
    write_walks(default_frames(), out / "trainer")
    for group in roster.GROUPS:
        for folder, label in roster.folders_of(source, group):
            ident = roster.trainer_id(group, label)
            if not index.get(ident, {}).get("walker") or (only and ident not in only):
                continue
            found = usable_sheet(ident, folder)
            if found is None:
                continue
            write_walks(walk_frames(*found), out / "trainer" / ident)
            done += 1
    return done


def install(cache, mod):
    copied = 0
    for path in sorted((cache / "trainer").rglob("walk-*.webp")):
        destination = mod / "assets" / "sprites" / path.relative_to(cache)
        if destination.parent.is_dir() and (not destination.is_file() or destination.read_bytes() != path.read_bytes()):
            roster.replace_file(path, destination)
            copied += 1
    return copied


def parse_args(argv):
    parser = argparse.ArgumentParser(description="Cut the trainers' walk cycles from their source sheets and install them")
    parser.add_argument("action", choices=("build", "install"))
    parser.add_argument("--source", type=Path, default=roster.SOURCE)
    parser.add_argument("--cache", type=Path, default=CACHE / "trainer-walks")
    parser.add_argument("--mod", type=Path, default=MOD)
    parser.add_argument("--only", nargs="*")
    return parser.parse_args(argv)


def main(argv=None):
    args = parse_args(argv)
    if args.action == "build":
        print(f"{build(args.source, args.cache, args.only)} walkers cut into {args.cache}")
    else:
        print(f"{install(args.cache, args.mod)} walk files installed into {args.mod}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
