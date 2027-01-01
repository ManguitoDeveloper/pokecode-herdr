import argparse
import contextlib
import errno
import fcntl
import json
import os
import re
import shutil
import stat
import sys
import time
from pathlib import Path

from packread import Stop, read_index, read_pack, require

OWNED = re.compile(r"[0-9a-f]{16}(?:\.part)?")
LOCK_NAME = ".lock"
WAIT_SECONDS = 300.0
POLL_SECONDS = 0.1
BLOCK_BYTES = 4096
MARGIN_BYTES = 200 * 1024 * 1024
REASON_BY_ERRNO = {
    errno.ENOSPC: "disk-full",
    errno.EDQUOT: "disk-full",
    errno.EROFS: "read-only",
    errno.EACCES: "read-only",
    errno.EPERM: "read-only",
}


def mode_of(path):
    try:
        return path.lstat().st_mode
    except FileNotFoundError:
        return 0


def is_folder(path):
    return stat.S_ISDIR(mode_of(path))


def make_folder(path):
    if is_folder(path):
        return
    if mode_of(path):
        path.unlink()
    path.mkdir()


def discard(path):
    if is_folder(path):
        shutil.rmtree(path)
        return
    if mode_of(path):
        path.unlink()


def stale_folders(cache, version):
    if not cache.is_dir():
        return []
    return [
        path
        for path in cache.iterdir()
        if path.name != version and OWNED.fullmatch(path.name) and is_folder(path)
    ]


def remove_unfinished(cache, version):
    for path in stale_folders(cache, f"{version}.part"):
        if path.name.endswith(".part"):
            shutil.rmtree(path, ignore_errors=True)


def retire(path):
    if path.name.endswith(".part"):
        return path
    retired = path.with_name(f"{path.name}.part")
    discard(retired)
    os.rename(path, retired)
    return retired


def remove_stale(cache, version):
    for path in stale_folders(cache, version):
        with contextlib.suppress(OSError):
            shutil.rmtree(retire(path), ignore_errors=True)


@contextlib.contextmanager
def locked(cache, wait):
    flags = os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK
    handle = os.open(cache / LOCK_NAME, flags, 0o644)
    try:
        require(stat.S_ISREG(os.fstat(handle).st_mode), "failed")
        deadline = time.monotonic() + wait
        while True:
            try:
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                require(time.monotonic() < deadline, "busy")
                time.sleep(POLL_SECONDS)
        yield
    finally:
        os.close(handle)


def contents(folder):
    if not is_folder(folder):
        return {}
    try:
        with os.scandir(folder) as found:
            return {item.name: item.stat().st_size if item.is_file(follow_symlinks=False) else -1 for item in found}
    except OSError:
        return {}


def has_all(folder, entry):
    found = contents(folder)
    sizes = [found.get(name, -1) for name in entry["files"]]
    return min(sizes, default=0) >= 0 and sum(sizes) == entry["unpacked"]


def complete(folder, packs):
    return is_folder(folder) and all(has_all(folder / pack_id, entry) for pack_id, entry in packs.items())


def in_place(folder, packs_folder, pack_id, entry):
    found = contents(folder)
    if found.keys() != set(entry["files"]) or -1 in found.values():
        return False
    files = read_pack(packs_folder, pack_id, entry)
    return all((folder / name).read_bytes() == data for name, data in files.items())


def check_space(cache, entries):
    if not entries:
        return
    needed = sum(entry["unpacked"] + BLOCK_BYTES * len(entry["files"]) for entry in entries)
    require(shutil.disk_usage(cache).free >= needed + MARGIN_BYTES, "disk-full")


def write_file(path, data):
    handle = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o644)
    with os.fdopen(handle, "wb") as out:
        out.write(data)


def place(folder, pack_id, files):
    staged = folder / f".{pack_id}.tmp"
    target = folder / pack_id
    discard(staged)
    staged.mkdir()
    for name, data in files.items():
        write_file(staged / name, data)
    discard(target)
    os.rename(staged, target)


def clear_strays(folder, ids):
    for path in folder.iterdir():
        if path.name not in ids:
            discard(path)


def work_folder(final, part):
    if is_folder(final):
        discard(part)
        return final
    discard(final)
    make_folder(part)
    return part


def build(packs_folder, cache, index):
    version = index["version"]
    final = cache / version
    part = cache / f"{version}.part"
    remove_unfinished(cache, version)
    folder = work_folder(final, part)
    packs = index["packs"]
    pending = [
        pack_id
        for pack_id in sorted(packs)
        if not in_place(folder / pack_id, packs_folder, pack_id, packs[pack_id])
    ]
    pending.sort(key=lambda pack_id: not has_all(folder / pack_id, packs[pack_id]))
    check_space(cache, [packs[pack_id] for pack_id in pending])
    for pack_id in pending:
        place(folder, pack_id, read_pack(packs_folder, pack_id, packs[pack_id]))
    require(is_folder(folder), "failed")
    clear_strays(folder, packs)
    require(is_folder(folder), "failed")
    if folder == part:
        os.rename(part, final)


def answer(cache, index, state):
    version = index["version"]
    return {"ok": True, "state": state, "version": version, "path": str(cache / version)}


def unpack(packs_folder, cache, wait=WAIT_SECONDS):
    index = read_index(packs_folder)
    final = cache / index["version"]
    state = "already"
    checked = index["version"]
    ready = complete(final, index["packs"])
    if ready and not stale_folders(cache, index["version"]):
        return answer(cache, index, state)
    try:
        cache.mkdir(parents=True, exist_ok=True)
        with locked(cache, wait):
            index = read_index(packs_folder)
            final = cache / index["version"]
            if not complete(final, index["packs"]):
                build(packs_folder, cache, index)
                state = "done"
            elif ready and checked == index["version"] == read_index(packs_folder)["version"]:
                remove_stale(cache, index["version"])
    except (OSError, Stop):
        if not complete(final, index["packs"]):
            raise
    return answer(cache, index, state)


def outcome(packs_folder, cache, wait):
    try:
        return unpack(packs_folder, cache, wait)
    except Stop as stop:
        return {"ok": False, "reason": stop.reason}
    except OSError as error:
        return {"ok": False, "reason": REASON_BY_ERRNO.get(error.errno, "failed")}
    except Exception:
        return {"ok": False, "reason": "failed"}


def main(argv=None):
    parser = argparse.ArgumentParser(description="Unpack the creature picture packs once.")
    parser.add_argument("--packs", required=True)
    parser.add_argument("--cache", required=True)
    parser.add_argument("--wait", type=float, default=WAIT_SECONDS)
    args = parser.parse_args(argv)
    result = outcome(Path(args.packs), Path(os.path.abspath(args.cache)), args.wait)
    print(json.dumps(result))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
