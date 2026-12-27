import argparse
import base64
import binascii
import hashlib
import json
import os
import re
import sys
from datetime import datetime

MAX_IMAGE_BYTES = 50 * 1024 * 1024
MAX_SCAN_BYTES = 256 * 1024 * 1024
DIGEST_CHARS = 32
HEIC_BRANDS = {b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis", b"mif1", b"msf1"}
IMAGE_HINT = b'"image"'
USER_LINE = re.compile(rb'"type"\s*:\s*"user"')


def sniff(data):
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data[:4] == b"GIF8" and data[5:6] == b"a":
        return "gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    if data[4:8] == b"ftyp" and data[8:12] in HEIC_BRANDS:
        return "heic"
    return None


def millis(stamp):
    if not isinstance(stamp, str):
        return None
    try:
        return int(datetime.fromisoformat(stamp.replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return None


def prepare(outdir):
    os.makedirs(outdir, mode=0o700, exist_ok=True)
    os.chmod(outdir, 0o700)


def store(outdir, data, ext):
    digest = hashlib.sha256(data).hexdigest()[:DIGEST_CHARS]
    path = os.path.join(outdir, f"{digest}.{ext}")
    if not os.path.exists(path):
        partial = f"{path}.{os.getpid()}.part"
        fd = os.open(partial, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
        os.replace(partial, path)
    return digest


def image_of(outdir, block):
    source = block.get("source")
    if not isinstance(source, dict) or source.get("type") != "base64":
        return None
    try:
        data = base64.b64decode(source.get("data", ""), validate=False)
    except (binascii.Error, ValueError):
        return None
    ext = sniff(data)
    if ext is None or len(data) > MAX_IMAGE_BYTES:
        return None
    return {"hash": store(outdir, data, ext), "ext": ext, "bytes": len(data)}


def blocks_of(message):
    content = message.get("content") if isinstance(message, dict) else None
    if not isinstance(content, list):
        return
    for block in content:
        if not isinstance(block, dict):
            continue
        if block.get("type") == "image":
            yield None, block
        if block.get("type") == "tool_result" and isinstance(block.get("content"), list):
            for inner in block["content"]:
                if isinstance(inner, dict) and inner.get("type") == "image":
                    yield block.get("tool_use_id"), inner


def entries_of(line, outdir):
    if IMAGE_HINT not in line or not USER_LINE.search(line):
        return []
    try:
        record = json.loads(line)
    except ValueError:
        return []
    if not isinstance(record, dict) or record.get("type") != "user" or not isinstance(record.get("uuid"), str):
        return []
    grouped = {}
    for tool, block in blocks_of(record.get("message")):
        image = image_of(outdir, block)
        if image is not None:
            grouped.setdefault(tool if isinstance(tool, str) else None, []).append(image)
    at = millis(record.get("timestamp"))
    return [{"id": record["uuid"], "at": at, "tool": tool, "images": images} for tool, images in grouped.items()]


def start_of(handle, size, begin):
    if begin > size or begin < 0:
        begin = 0
    if size - begin > MAX_SCAN_BYTES:
        begin = size - MAX_SCAN_BYTES
        handle.seek(begin)
        skipped = handle.readline()
        return begin + len(skipped)
    handle.seek(begin)
    return begin


def scan(transcript, outdir, begin):
    prepare(outdir)
    found = []
    with open(transcript, "rb") as handle:
        size = os.fstat(handle.fileno()).st_size
        position = start_of(handle, size, begin)
        for line in handle:
            if not line.endswith(b"\n"):
                break
            position += len(line)
            found.extend(entries_of(line, outdir))
    return {"next": position, "size": size, "found": found}


def checked(transcript):
    real = os.path.realpath(transcript)
    if real != transcript or not transcript.endswith(".jsonl") or not os.path.isfile(real):
        raise SystemExit("not a transcript file")


def main(argv):
    parser = argparse.ArgumentParser()
    parser.add_argument("transcript")
    parser.add_argument("outdir")
    parser.add_argument("--from", dest="begin", type=int, default=0)
    args = parser.parse_args(argv)
    if not os.path.isabs(args.outdir):
        raise SystemExit("outdir must be absolute")
    checked(args.transcript)
    json.dump(scan(args.transcript, args.outdir, args.begin), sys.stdout, separators=(",", ":"))


if __name__ == "__main__":
    main(sys.argv[1:])
