import hashlib
import json
import struct
import sys

HEADER = 10
MAX_TAG = 16 * 1024 * 1024
UTF16 = (1, 2)


def syncsafe(raw):
    return (raw[0] << 21) | (raw[1] << 14) | (raw[2] << 7) | raw[3]


def read_tag(path):
    with open(path, "rb") as handle:
        head = handle.read(HEADER)
        if head[:3] != b"ID3":
            return None
        size = min(syncsafe(head[6:10]), MAX_TAG)
        body = handle.read(size)
    if head[5] & 0x80:
        body = body.replace(b"\xff\x00", b"\xff")
    return head[3], head[5], body


def frames_start(version, flags, body):
    if not flags & 0x40:
        return 0
    if version == 4:
        return syncsafe(body[0:4])
    return struct.unpack(">I", body[0:4])[0] + 4


def after_text(data, start, encoding):
    if encoding in UTF16:
        at = start
        while at + 1 < len(data) and data[at:at + 2] != b"\x00\x00":
            at += 2
        return data[at + 2:]
    at = data.index(b"\x00", start)
    return data[at + 1:]


def picture_v2(data):
    return after_text(data, 5, data[0])


def picture_v3(data):
    start = data.index(b"\x00", 1) + 2
    return after_text(data, start, data[0])


def frames(version, body, pos):
    while pos + HEADER <= len(body):
        if version == 2:
            name = body[pos:pos + 3]
            if name[0] == 0:
                return
            length = int.from_bytes(body[pos + 3:pos + 6], "big")
            yield name, body[pos + 6:pos + 6 + length]
            pos += 6 + length
            continue
        name = body[pos:pos + 4]
        if name[0] == 0:
            return
        raw = body[pos + 4:pos + 8]
        length = syncsafe(raw) if version == 4 else struct.unpack(">I", raw)[0]
        yield name, body[pos + 10:pos + 10 + length]
        pos += 10 + length


def picture(path):
    try:
        tag = read_tag(path)
        if tag is None:
            return None
        version, flags, body = tag
        for name, data in frames(version, body, frames_start(version, flags, body)):
            if name == b"PIC" and version == 2:
                return picture_v2(data)
            if name == b"APIC":
                return picture_v3(data)
    except (OSError, ValueError, IndexError, struct.error):
        return None
    return None


def digest(image):
    return hashlib.sha1(image).hexdigest()[:12]


def extension(image):
    if image[:4] == b"\x89PNG":
        return "png"
    return "jpg"


def hashes(paths):
    result = {}
    for path in paths:
        image = picture(path)
        result[path] = None if not image else digest(image)
    print(json.dumps(result))
    return 0


def extract(path, base):
    image = picture(path)
    if not image:
        return 1
    target = f"{base}.{extension(image)}"
    with open(target, "wb") as handle:
        handle.write(image)
    print(target)
    return 0


def main(argv):
    if len(argv) >= 2 and argv[0] == "hash":
        return hashes(argv[1:])
    if len(argv) == 3 and argv[0] == "extract":
        return extract(argv[1], argv[2])
    return 2


sys.exit(main(sys.argv[1:]))
