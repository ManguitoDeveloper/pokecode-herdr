from common import write_bytes
from source import FetchError, Repo

REPO = "google/fonts"
REF = "7af0d90b4d532ffa4b041937b560c6df4e7b1e95"
FILES = {
    "PixelifySans[wght].ttf": "ofl/pixelifysans/PixelifySans[wght].ttf",
    "OFL.txt": "ofl/pixelifysans/OFL.txt",
}
TTF_MAGIC = (b"\x00\x01\x00\x00", b"OTTO", b"true")


def build(out):
    repo = Repo(REPO, REF)
    for name, path in FILES.items():
        data = repo.require(path).read_bytes()
        if name.endswith(".ttf") and data[:4] not in TTF_MAGIC:
            raise FetchError(f"{path}: not a font file")
        write_bytes(out / "fonts" / name, data)
