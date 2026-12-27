import argparse
import hashlib
import re
from collections import Counter, namedtuple
from pathlib import Path

from PIL import Image

import frames
import speech

DOWNLOADS = Path.home() / "Downloads"
SKIN_FOLDER = Path("Graphics") / "Windowskins"
WINDOWSKIN = "windowskin"
SPEECH = "speech"
SQUARE = (48, 48)
BUBBLES = ((96, 48), (80, 48), (80, 80))
SHEETS = {(192, 128): 128, (128, 128): 64}

PACKS = (
    ("essentials", "Pokemon Essentials v21.1 2023-07-30", "Essentials"),
    ("indigo", "Pokemon Indigo 4.0.2 EN-6", "Indigo"),
    ("iberia", "Pokémon Iberia V2.03", "Iberia"),
    ("insurgence", "Pokemon Insurgence 1.2.7 Core", "Insurgence"),
    ("zeta", "Pokemon Zeta 1.5.5.2", "Zeta"),
)
GAMES = ("dp", "pl", "hgss", "em", "frlg", "rs", "ug")
GROUP_ORDER = GAMES + ("essentials", "indigo", "iberia", "insurgence", "zeta")
PACK_NAME = {key: name for key, _, name in PACKS}
PACK_RANK = {key: rank for rank, (key, _, _) in enumerate(PACKS)}
GAME_NAME = {"dp": "DP", "pl": "PL", "hgss": "HGSS", "em": "EM", "frlg": "FRLG", "rs": "RS", "ug": "UG"}
SHEET_NAMES = {
    "001-blue01": ("blue01", "Blue 01"),
    "window": ("window", "Window"),
    "windowskin": ("windowskin", "Windowskin"),
    "speechshow": ("speechshow", "Speech show"),
    "signshow2to": ("signshow", "Sign show"),
    "azul": ("azul", "Azul"),
}

Skin = namedtuple("Skin", "key label group family shape pack path")

NUMBERED_SPEECH = re.compile(r"^speech (dp|hgss|pl) (\d+)$")
LONE_SPEECH = re.compile(r"^speech (em|frlg|rs)$")
UG_SPEECH = re.compile(r"^speech ug (\d+)$")
SIGN = re.compile(r"^sign hgss (\w+)$")
CHOICE = re.compile(r"^choice (\d+)( a)?$")
NUMBERED_LABEL = re.compile(r"^([A-Z]+|Choice) \d+$")
TEXT_SKIN = re.compile(r"^(em|frlg|rs)textskin(\d*)$")


def pixels_of(path):
    image = Image.open(path).convert("RGBA")
    data = bytearray(image.tobytes())
    for at in range(0, len(data), 4):
        if data[at + 3] == 0:
            data[at : at + 3] = b"\0\0\0"
    return image, (image.size, hashlib.sha1(bytes(data)).hexdigest())


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def pretty(stem):
    spaced = re.sub(r"([a-z])(\d)", r"\1 \2", stem.replace("_", " "))
    return spaced[:1].upper() + spaced[1:]


def named(pack, key, label, group, family, shape, path):
    if pack == "essentials":
        return Skin(key, label, group, family, shape, pack, path)
    if group == pack:
        return Skin(f"{pack}-{key}", label, group, family, shape, pack, path)
    return Skin(f"{key}-{pack}", f"{label} ({PACK_NAME[pack]})", group, family, shape, pack, path)


def speech_skin(pack, stem, shape, path):
    found = NUMBERED_SPEECH.match(stem)
    if found:
        game, number = found.groups()
        return named(pack, f"{game}-{number}", f"{GAME_NAME[game]} {number}", game, SPEECH, shape, path)
    found = LONE_SPEECH.match(stem)
    if found:
        game = found.group(1)
        return named(pack, game, GAME_NAME[game], game, SPEECH, shape, path)
    found = UG_SPEECH.match(stem)
    if found:
        return named(pack, f"ug-{found.group(1)}", f"UG {found.group(1)}", "ug", SPEECH, shape, path)
    found = SIGN.match(stem)
    if found:
        return named(pack, f"sign-hgss-{found.group(1)}", f"HGSS sign {found.group(1)}", "hgss", SPEECH, shape, path)
    found = TEXT_SKIN.match(stem)
    if found:
        game, number = found.groups()
        suffix = ""
        if number:
            suffix = f" {number}"
        return named(pack, f"{game}-text{number}", f"{GAME_NAME[game]}{suffix}", game, SPEECH, shape, path)
    return named(pack, slug(stem), pretty(stem), pack, SPEECH, shape, path)


def square_skin(pack, stem, path):
    if stem == "choice dp":
        return named(pack, "dp", "Choice DP", "dp", WINDOWSKIN, "square", path)
    if stem == "choice ug":
        return named(pack, "ug", "Choice UG", "ug", WINDOWSKIN, "square", path)
    found = CHOICE.match(stem)
    if found:
        number, extra = found.groups()
        suffix = ""
        if extra:
            suffix = " a"
        return named(pack, f"{number}{slug(suffix)}", f"Choice {number}{suffix}", pack, WINDOWSKIN, "square", path)
    return named(pack, slug(stem), pretty(stem), pack, WINDOWSKIN, "square", path)


def sheet_skin(pack, stem, size, path):
    key, label = SHEET_NAMES.get(stem.lower(), (slug(stem), pretty(stem)))
    return named(pack, key, label, pack, WINDOWSKIN, f"sheet-{SHEETS[size]}", path)


def classify(pack, path, relative):
    if len(relative.parts) > 1:
        return None, "a folder of sign banners and tile strips, not 9-slice skins"
    if path.suffix.lower() != ".png":
        return None, "not an image"
    image, _ = pixels_of(path)
    stem = path.stem.lower()
    if image.size == SQUARE:
        return square_skin(pack, stem, path), ""
    if image.size in BUBBLES:
        return speech_skin(pack, stem, "bubble", path), ""
    if image.size in SHEETS:
        return sheet_skin(pack, stem, image.size, path), ""
    return None, f"{image.width}x{image.height}, not a skin size"


def order_key(skin):
    numbered = NUMBERED_LABEL.match(skin.label) is not None
    parts = [int(part) if part.isdigit() else part for part in re.split(r"(\d+)", skin.label)]
    return (GROUP_ORDER.index(skin.group), PACK_RANK[skin.pack], not numbered, [str(part).zfill(4) for part in parts])


def scan(downloads=DOWNLOADS):
    seen = {}
    kept = []
    rows = []
    for pack, folder, _ in PACKS:
        root = downloads / folder / SKIN_FOLDER
        for path in sorted(root.rglob("*")):
            if path.is_dir():
                continue
            skin, reason = classify(pack, path, path.relative_to(root))
            if skin is None:
                rows.append((pack, path.relative_to(root).as_posix(), "skipped", reason))
                continue
            _, digest = pixels_of(path)
            if digest in seen:
                rows.append((pack, path.relative_to(root).as_posix(), "duplicate", f"same pixels as {seen[digest]}"))
                continue
            seen[digest] = f"{pack}/{path.relative_to(root).as_posix()}"
            kept.append(skin)
    return sorted(kept, key=order_key), rows


def summary(kept, rows, skipped):
    counts = Counter((skin.pack, skin.family) for skin in kept)
    lines = []
    for pack, _, name in PACKS:
        found = {status: sum(1 for row in rows if row[0] == pack and row[2] == status) for status in ("duplicate", "skipped")}
        lines.append(
            f"{name}: windowskin {counts[(pack, WINDOWSKIN)]}, speech {counts[(pack, SPEECH)]}, "
            f"duplicate {found['duplicate']}, not frames {found['skipped']}"
        )
    for skin, reason in skipped:
        lines.append(f"not cut: {skin.pack}/{skin.path.name}: {reason}")
    return "\n".join(lines)


def build(downloads, frame_out, frame_manifest, speech_out, speech_manifest):
    kept, rows = scan(downloads)
    cut_frames, frame_skips = frames.build([skin for skin in kept if skin.family == WINDOWSKIN], frame_out, frame_manifest)
    cut_speech, speech_skips = speech.build([skin for skin in kept if skin.family == SPEECH], speech_out, speech_manifest)
    cut = [entry[0] for entry in cut_frames] + [entry[0] for entry in cut_speech]
    return cut, rows, frame_skips + speech_skips


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--downloads", type=Path, default=DOWNLOADS)
    parser.add_argument("--frames", type=Path, default=frames.OUT)
    parser.add_argument("--frames-manifest", type=Path, default=frames.MANIFEST)
    parser.add_argument("--speech", type=Path, default=speech.OUT)
    parser.add_argument("--speech-manifest", type=Path, default=speech.MANIFEST)
    args = parser.parse_args()
    cut, rows, skipped = build(args.downloads, args.frames, args.frames_manifest, args.speech, args.speech_manifest)
    print(summary(cut, rows, skipped))


if __name__ == "__main__":
    main()
