import argparse
import base64
import datetime
import hashlib
import json
import posixpath
import re
import shutil
import subprocess
import sys
import tarfile
import xml.etree.ElementTree as ET
from pathlib import Path

PACKAGE = "material-icon-theme"
REGISTRY = "https://registry.npmjs.org/"
MANIFEST = "package/dist/material-icons.json"
LICENSE_MEMBER = "package/LICENSE"
ICON_ROOT = "package/icons/"
LICENSE_NAME = "LICENSE-material-icon-theme.txt"
MOD = Path(__file__).resolve().parents[2]
ICONS_DIR = MOD / "assets" / "ui" / "file-icons"
MAP_FILE = MOD / "features" / "bench" / "iconmap.js"
BUILD_ROOT = Path.home() / ".local" / "state" / "pokecode" / "bench-build"
MAX_MEMBERS = 5000
MAX_ICON_BYTES = 262144
MAX_MANIFEST_BYTES = 4194304
RELEASE = re.compile(r"^(\d+)\.(\d+)\.(\d+)$")
FORBIDDEN_TAGS = {"script", "foreignObject", "iframe", "image"}
TABLES = ("fileNames", "fileExtensions", "folderNames")
SVG_NAMESPACE = "{http://www.w3.org/2000/svg}"


class BuildError(Exception):
    pass


def run_text(argv):
    done = subprocess.run(argv, capture_output=True, text=True, check=False)
    if done.returncode != 0:
        raise BuildError(f"{argv[0]} failed: {done.stderr.strip()[:300]}")
    return done.stdout


def newest_release(times, major, min_age_days, now):
    cutoff = now - datetime.timedelta(days=min_age_days)
    found = []
    for version, stamp in times.items():
        match = RELEASE.match(version)
        if not match or int(match.group(1)) != major:
            continue
        published = datetime.datetime.fromisoformat(stamp.replace("Z", "+00:00"))
        if published <= cutoff:
            found.append((tuple(int(part) for part in match.groups()), version))
    if not found:
        raise BuildError(f"no {major}.x release is older than {min_age_days} days")
    return max(found)[1]


def resolve_version(run, major, min_age_days, now):
    times = json.loads(run(["pnpm", "view", PACKAGE, "time", "--json"]))
    return newest_release(times, major, min_age_days, now)


def tarball_info(run, version):
    info = json.loads(run(["pnpm", "view", f"{PACKAGE}@{version}", "dist.tarball", "dist.integrity", "--json"]))
    url = info["dist.tarball"]
    if not url.startswith(REGISTRY) or not url.endswith(".tgz"):
        raise BuildError(f"unexpected tarball url {url}")
    return url, info["dist.integrity"]


def check_integrity(data, integrity):
    algorithm, _, expected = integrity.partition("-")
    if algorithm != "sha512":
        raise BuildError(f"unsupported integrity {algorithm}")
    actual = base64.b64encode(hashlib.sha512(data).digest()).decode()
    if actual != expected:
        raise BuildError("tarball integrity mismatch")


def fetch_tarball(run, folder, version):
    folder = Path(folder)
    url, integrity = tarball_info(run, version)
    target = folder / f"{PACKAGE}-{version}.tgz"
    if not target.exists():
        folder.mkdir(parents=True, exist_ok=True)
        if any(folder.iterdir()):
            raise BuildError(f"{folder} is not empty")
        run(["curl", "-fsSL", "-o", str(target), url])
    check_integrity(target.read_bytes(), integrity)
    return target


def check_members(archive):
    members = archive.getmembers()
    if len(members) > MAX_MEMBERS:
        raise BuildError("too many archive members")
    for member in members:
        name = member.name
        parts = name.split("/")
        if name.startswith("/") or "\\" in name or ".." in parts or "" in parts[:-1]:
            raise BuildError(f"unsafe member path {name}")
        if not (member.isfile() or member.isdir()):
            raise BuildError(f"unsupported member type {name}")
        if parts[0] != "package":
            raise BuildError(f"member outside package/ {name}")
    return {member.name: member for member in members}


def read_member(archive, members, name, limit):
    member = members.get(name)
    if member is None or not member.isfile():
        raise BuildError(f"missing {name}")
    if member.size > limit:
        raise BuildError(f"{name} is too large")
    return archive.extractfile(member).read()


def check_svg(name, data):
    try:
        root = ET.fromstring(data)
    except ET.ParseError as error:
        raise BuildError(f"{name} is not valid xml") from error
    if root.tag != f"{SVG_NAMESPACE}svg":
        raise BuildError(f"{name} is not an svg")
    for node in root.iter():
        tag = node.tag.rsplit("}", 1)[-1]
        if tag in FORBIDDEN_TAGS:
            raise BuildError(f"{name} contains <{tag}>")


def lowered(table):
    result = {}
    for key, icon in table.items():
        folded = key.lower()
        if folded == "__proto__":
            raise BuildError("reserved key in manifest")
        if result.setdefault(folded, icon) != icon:
            raise BuildError(f"{key} collides after lower-casing")
    return dict(sorted(result.items()))


def collect(manifest):
    tables = {name: lowered(manifest[name]) for name in TABLES}
    file_icon = manifest["file"]
    folder_icon = manifest["folder"]
    open_icon = manifest["folderExpanded"]
    folders = {folder_icon, *tables["folderNames"].values()}
    wanted = {file_icon, folder_icon, open_icon}
    wanted.update(tables["fileNames"].values())
    wanted.update(tables["fileExtensions"].values())
    wanted.update(folders)
    wanted.update(f"{icon}-open" for icon in folders)
    return tables, file_icon, folder_icon, open_icon, sorted(wanted)


def icon_member(manifest, icon):
    definition = manifest["iconDefinitions"].get(icon)
    if definition is None:
        raise BuildError(f"{icon} has no definition")
    name = posixpath.normpath(posixpath.join("package/dist", definition["iconPath"]))
    if not name.startswith(ICON_ROOT) or "/" in name[len(ICON_ROOT):]:
        raise BuildError(f"{icon} points outside the icon folder")
    return name


def render_iconmap(tables, file_icon, folder_icon, open_icon, icons):
    body = {
        "file": file_icon,
        "folder": folder_icon,
        "folderOpen": open_icon,
        **{name: {"__proto__": None, **table} for name, table in tables.items()},
        "paths": {"__proto__": None, **{icon: f"{icon}.svg" for icon in icons}},
    }
    return "export default " + json.dumps(body, indent=2, ensure_ascii=True) + ";\n"


def build(tarball, icons_dir, map_file):
    icons_dir = Path(icons_dir)
    map_file = Path(map_file)
    with tarfile.open(tarball, "r:gz") as archive:
        members = check_members(archive)
        manifest = json.loads(read_member(archive, members, MANIFEST, MAX_MANIFEST_BYTES))
        tables, file_icon, folder_icon, open_icon, wanted = collect(manifest)
        licence = read_member(archive, members, LICENSE_MEMBER, MAX_ICON_BYTES)
        svgs = {}
        for icon in wanted:
            name = icon_member(manifest, icon)
            svgs[icon] = read_member(archive, members, name, MAX_ICON_BYTES)
            check_svg(name, svgs[icon])
    if icons_dir.exists():
        foreign = sorted(
            entry.name
            for entry in icons_dir.iterdir()
            if entry.is_dir() or entry.is_symlink() or not (entry.suffix == ".svg" or entry.name == LICENSE_NAME)
        )
        if foreign:
            raise BuildError(f"{icons_dir} holds files that are not icons: {', '.join(foreign[:5])}")
        shutil.rmtree(icons_dir)
    icons_dir.mkdir(parents=True)
    for icon, data in svgs.items():
        (icons_dir / f"{icon}.svg").write_bytes(data)
    (icons_dir / LICENSE_NAME).write_bytes(licence)
    map_file.parent.mkdir(parents=True, exist_ok=True)
    map_file.write_text(render_iconmap(tables, file_icon, folder_icon, open_icon, wanted), encoding="utf-8")
    return len(svgs), sum(len(data) for data in svgs.values())


def main(argv=None):
    parser = argparse.ArgumentParser(description="Generate the Material icon set and iconmap.js")
    parser.add_argument("--icons", type=Path, default=ICONS_DIR)
    parser.add_argument("--map", type=Path, default=MAP_FILE)
    parser.add_argument("--work", type=Path, default=BUILD_ROOT)
    parser.add_argument("--version")
    parser.add_argument("--tarball", type=Path)
    parser.add_argument("--major", type=int, default=5)
    parser.add_argument("--min-age-days", type=int, default=1)
    args = parser.parse_args(argv)
    try:
        tarball = args.tarball
        if tarball is None:
            now = datetime.datetime.now(datetime.timezone.utc)
            version = args.version or resolve_version(run_text, args.major, args.min_age_days, now)
            tarball = fetch_tarball(run_text, args.work / version, version)
        count, size = build(tarball, args.icons, args.map)
    except (BuildError, OSError, KeyError, ValueError, tarfile.TarError) as error:
        print(f"build failed: {error}", file=sys.stderr)
        return 1
    print(f"{count} icons, {size} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
