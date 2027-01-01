import hashlib
import json
import re
import stat
from pathlib import Path

ID = re.compile(r"[0-9]{4}")
NAME = re.compile(r"[a-z0-9][a-z0-9-]*(?:@half)?\.(?:png|webp)")
NAME_LIMIT = 80
VERSION = re.compile(r"[0-9a-f]{16}")
DIGEST = re.compile(r"[0-9a-f]{64}")
BLOCK = 512
END = bytes(BLOCK * 2)
SIZE_FIELD = re.compile(rb"[0-7]{11}")


class Stop(Exception):
    def __init__(self, reason):
        super().__init__(reason)
        self.reason = reason


def require(condition, reason):
    if not condition:
        raise Stop(reason)


def matches(pattern, value):
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def is_name(value):
    return matches(NAME, value) and len(value) <= NAME_LIMIT


def is_count(value):
    return type(value) is int and value >= 0


def version_of(packs):
    lines = "".join(f"{pack_id} {packs[pack_id]['sha256']}\n" for pack_id in sorted(packs))
    return hashlib.sha256(lines.encode("ascii")).hexdigest()[:16]


def check_entry(pack_id, entry):
    require(matches(ID, pack_id) and isinstance(entry, dict), "bad-index")
    require(matches(DIGEST, entry.get("sha256")), "bad-index")
    require(is_count(entry.get("size")) and is_count(entry.get("unpacked")), "bad-index")
    files = entry.get("files")
    require(isinstance(files, list) and all(map(is_name, files)), "bad-index")
    require(len(set(files)) == len(files), "bad-index")


def read_index(folder):
    path = Path(folder) / "index.json"
    try:
        require(stat.S_ISREG(path.lstat().st_mode), "bad-index")
        index = json.loads(path.read_bytes().decode("utf-8"))
    except FileNotFoundError:
        raise Stop("no-index")
    except (OSError, ValueError, RecursionError):
        raise Stop("bad-index")
    require(isinstance(index, dict) and index.get("format") == 1, "bad-index")
    packs = index.get("packs")
    require(isinstance(packs, dict) and bool(packs), "bad-index")
    for pack_id, entry in packs.items():
        check_entry(pack_id, entry)
    require(matches(VERSION, index.get("version")), "bad-index")
    require(index["version"] == version_of(packs), "bad-index")
    return index


def pack_bytes(path, entry):
    try:
        info = path.lstat()
        require(stat.S_ISREG(info.st_mode) and info.st_size == entry["size"], "damaged")
        data = path.read_bytes()
    except OSError:
        raise Stop("damaged")
    require(len(data) == entry["size"], "damaged")
    require(hashlib.sha256(data).hexdigest() == entry["sha256"], "damaged")
    return data


def octal(value, width):
    return f"{value:0{width - 1}o}\0".encode("ascii")


def header_of(name, size):
    header = bytearray(BLOCK)
    for at, value in (
        (0, name),
        (100, octal(0o644, 8)),
        (108, octal(0, 8)),
        (116, octal(0, 8)),
        (124, octal(size, 12)),
        (136, octal(0, 12)),
        (148, b" " * 8),
        (156, b"0"),
        (257, b"ustar\x0000"),
        (329, octal(0, 8)),
        (337, octal(0, 8)),
    ):
        header[at : at + len(value)] = value
    header[148:156] = octal(sum(header), 7) + b" "
    return bytes(header)


def member_at(data, at, names):
    header = data[at : at + BLOCK]
    path = header[:100].split(b"\0", 1)[0]
    require(path in names and SIZE_FIELD.fullmatch(header[124:135]) is not None, "damaged")
    size = int(header[124:135], 8)
    require(header == header_of(path, size), "damaged")
    end = at + BLOCK + size
    following = end + -size % BLOCK
    require(following <= len(data) and data[end:following] == bytes(following - end), "damaged")
    return names[path], data[at + BLOCK : end], following


def read_members(pack_id, data, entry):
    names = {f"{pack_id}/{name}".encode("ascii"): name for name in entry["files"]}
    files = {}
    at = 0
    while at + len(END) < len(data):
        name, content, at = member_at(data, at, names)
        require(name not in files, "damaged")
        files[name] = content
    require(data[at:] == END, "damaged")
    require(len(files) == len(names), "damaged")
    require(sum(map(len, files.values())) == entry["unpacked"], "damaged")
    return files


def read_pack(folder, pack_id, entry):
    return read_members(pack_id, pack_bytes(Path(folder) / f"{pack_id}.tar", entry), entry)
