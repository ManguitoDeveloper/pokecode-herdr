import argparse
import hashlib
import os
import stat
import sys

OK = 0
REFUSED = 5
STALE = 3
FAILED = 4


class Refused(Exception):
    pass


def fold(path):
    return os.path.normpath(path).lower()


def inside(child, parent):
    if parent == "/":
        return True
    return child == parent or child.startswith(parent + "/")


def check_tmp(tmp, tmp_root):
    if not os.path.isabs(tmp) or not os.path.isabs(tmp_root):
        raise Refused("paths must be absolute")
    if os.path.islink(tmp):
        raise Refused("the staged file is a symlink")
    real_tmp = os.path.realpath(tmp)
    real_root = os.path.realpath(tmp_root)
    if not inside(fold(real_tmp), fold(real_root)) or fold(real_tmp) == fold(real_root):
        raise Refused("the staged file is outside the save folder")
    if not os.path.isfile(real_tmp):
        raise Refused("the staged file is missing")
    return real_tmp


def check_target(dest, root, protect):
    if not os.path.isabs(dest) or not os.path.isabs(root):
        raise Refused("paths must be absolute")
    real_dest = os.path.realpath(dest)
    real_root = os.path.realpath(root)
    target = fold(real_dest)
    base = fold(real_root)
    if target == base or not inside(target, base):
        raise Refused("the target is outside the repo")
    if ".git" in target[len(base) :].strip("/").split("/"):
        raise Refused("the target is inside .git")
    for entry in protect:
        guarded = fold(os.path.realpath(entry))
        if inside(target, guarded) or inside(guarded, base) or inside(base, guarded):
            raise Refused("the repo is read-only")
    if not os.path.isfile(real_dest):
        raise Refused("the target is not an existing file")
    return real_dest


def read_text_bytes(path):
    with open(path, "rb") as handle:
        data = handle.read()
    if data.startswith(b"\xef\xbb\xbf"):
        raise Refused("the file starts with a byte order mark")
    try:
        data.decode("utf-8")
    except UnicodeDecodeError:
        raise Refused("the file is not valid UTF-8")
    return data


def replace_atomically(source, target):
    folder = os.path.dirname(target)
    side = os.path.join(folder, ".%s.%d.savetmp" % (os.path.basename(target), os.getpid()))
    mode = stat.S_IMODE(os.stat(target).st_mode)
    descriptor = os.open(side, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(descriptor, "wb") as out, open(source, "rb") as src:
            for block in iter(lambda: src.read(1 << 16), b""):
                out.write(block)
            out.flush()
            os.fsync(out.fileno())
        os.chmod(side, mode)
        os.replace(side, target)
    except BaseException:
        if os.path.lexists(side):
            os.unlink(side)
        raise


def save(tmp, dest, expected, root, tmp_root, protect):
    real_tmp = check_tmp(tmp, tmp_root)
    real_dest = check_target(dest, root, protect)
    if len(expected) != 64 or any(char not in "0123456789abcdef" for char in expected.lower()):
        raise Refused("the expected hash is not a sha256")
    if hashlib.sha256(read_text_bytes(real_dest)).hexdigest() != expected.lower():
        return STALE
    replace_atomically(real_tmp, real_dest)
    return OK


def parse(argv):
    parser = argparse.ArgumentParser(prog="save.py", add_help=False)
    parser.add_argument("tmp")
    parser.add_argument("dest")
    parser.add_argument("expected")
    parser.add_argument("--root", required=True)
    parser.add_argument("--tmp-root", required=True)
    parser.add_argument("--protect", action="append", default=[])
    return parser.parse_args(argv)


def main(argv):
    try:
        args = parse(argv)
    except SystemExit:
        sys.stderr.write("usage: save.py <tmp> <dest> <sha256> --root <repo> --tmp-root <dir> [--protect <path>]\n")
        return REFUSED
    try:
        code = save(args.tmp, args.dest, args.expected, args.root, args.tmp_root, args.protect)
    except Refused as error:
        sys.stderr.write("refused: %s\n" % error)
        return REFUSED
    except OSError as error:
        sys.stderr.write("failed: %s\n" % error)
        return FAILED
    if code == STALE:
        sys.stderr.write("stale: the file changed on disk\n")
    return code


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
