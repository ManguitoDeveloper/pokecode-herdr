import json
import subprocess
import sys
from pathlib import Path

FFMPEG = "/opt/homebrew/bin/ffmpeg"
FFPROBE = "/opt/homebrew/bin/ffprobe"
KINDS = ("ME", "SE")
MANIFEST_VERSION = 1


def sources(audio):
    return sorted((kind, path) for kind in KINDS for path in (Path(audio) / kind).glob("*.ogg"))


def duration_ms(path):
    out = subprocess.run(
        [FFPROBE, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    return round(float(out) * 1000)


def to_mp3(source, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [FFMPEG, "-v", "error", "-y", "-i", str(source), "-codec:a", "libmp3lame", "-q:a", "4", "-map_metadata", "-1", "-bitexact", str(target)],
        check=True,
    )


def build(audio, root):
    sounds = Path(root) / "assets" / "sounds"
    found = sources(audio)
    if not found:
        raise SystemExit(f"no OGG files under {audio}")
    sounds.mkdir(parents=True, exist_ok=True)
    files = {}
    for kind, source in found:
        target = sounds / kind / f"{source.stem}.mp3"
        to_mp3(source, target)
        files[f"{kind}/{source.stem}"] = {"ms": duration_ms(target)}
    manifest = {"v": MANIFEST_VERSION, "files": dict(sorted(files.items()))}
    (sounds / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return manifest


def main(argv):
    if len(argv) < 2:
        raise SystemExit("usage: convert_sounds.py <Essentials Audio folder> [mod folder]")
    audio = Path(argv[1]).expanduser()
    root = Path(argv[2]).expanduser() if len(argv) > 2 else Path(__file__).resolve().parents[2]
    manifest = build(audio, root)
    print(f"converted {len(manifest['files'])} sounds into {root / 'assets' / 'sounds'}")


if __name__ == "__main__":
    main(sys.argv)
