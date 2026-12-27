import argparse
import sys
from pathlib import Path

TOOLS = Path(__file__).resolve().parents[1]
MOD = TOOLS.parent
sys.path.insert(0, str(TOOLS / "sprites"))

import uiicons
from common import STATE, png_bytes, write_bytes

FOLDERS = {"indigo": STATE / "indigo" / "icons", "owner-sheet": STATE / "owner-sheet" / "icons"}
OUT = MOD / "assets" / "ui" / "icons"
SHRINK = {"owner-sheet": 1}
CANVASES = {"terminal": (22, 22)}
ROLES = {
    "files": ("owner-sheet", "files.png"),
    "changes": ("owner-sheet", "changes.png"),
    "gallery": ("owner-sheet", "gallery.png"),
    "prs": ("owner-sheet", "prs.png"),
    "containers": ("owner-sheet", "containers.png"),
    "camp": ("indigo", "hoguera-frame0.png"),
    "team": ("owner-sheet", "team.png"),
    "map": ("owner-sheet", "map.png"),
    "trainer": ("owner-sheet", "trainer.png"),
    "home": ("owner-sheet", "home.png"),
    "menu": ("indigo", "menuBag.png"),
    "terminal": ("owner-sheet", "terminal.png"),
    "radio": ("owner-sheet", "radio.png"),
}


def read(folders, role):
    game, name = ROLES[role]
    return uiicons.read_tile(folders[game], name, CANVASES.get(role, uiicons.SQUARE), SHRINK.get(game, uiicons.FACTOR))


def problem(folders, role):
    try:
        read(folders, role)
    except (OSError, ValueError) as error:
        return f"hudicons.{role}: {ROLES[role][1]}: {error}"
    return None


def check(folders=FOLDERS):
    found = [problem(folders, role) for role in ROLES]
    return [line for line in found if line is not None]


def build(out=OUT, folders=FOLDERS):
    written = []
    for role in ROLES:
        target = out / f"{role}@half.png"
        write_bytes(target, png_bytes(read(folders, role)))
        written.append(target)
    return written


def folder_option(text):
    game, _, path = text.partition("=")
    if game not in FOLDERS or not path:
        raise argparse.ArgumentTypeError(f"expected <{'|'.join(FOLDERS)}>=<folder>, got {text}")
    return game, Path(path)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--src", type=folder_option, action="append", default=[])
    args = parser.parse_args()
    folders = {**FOLDERS, **dict(args.src)}
    problems = check(folders)
    if problems:
        raise SystemExit("\n".join(problems))
    for target in build(args.out, folders):
        print(target)


if __name__ == "__main__":
    main()
