from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
SOURCES = HERE / "sources"
DERIVED = SOURCES / "derived"
WIDTH, HEIGHT = 512, 384
CLEAR = (0, 0, 0, 0)
AIRMAIL_BAND_ROWS = ((0, 20), (358, 384))
AIRMAIL_SIDE = 26
AIRMAIL_SHADOW_ROWS = (378, 384)
AIRMAIL_SIDE_FRAME = 6
AIRMAIL_SHADOW_REF = 100
SPLITS = {
    "music": {"box": (180, 330, 56, 300), "ref_x": 400, "shift": 0},
    "question": {"box": (200, 310, 100, 220), "ref_x": 100, "shift": 174},
}


def load(path):
    return Image.open(path).convert("RGBA")


def mirror_airmail(source):
    out = source.copy()
    src, dst = source.load(), out.load()
    for y in range(HEIGHT):
        full = any(a <= y < b for a, b in AIRMAIL_BAND_ROWS)
        reach = WIDTH // 2 if full else AIRMAIL_SIDE
        for x in range(reach):
            dst[WIDTH - 1 - x, y] = src[x, y]
    for y in range(*AIRMAIL_SHADOW_ROWS):
        for x in range(WIDTH - 16, WIDTH - AIRMAIL_SIDE_FRAME):
            dst[x, y] = src[AIRMAIL_SHADOW_REF, y]
    return out


def split(source, box, ref_x, shift):
    base = source.copy()
    src, plain = source.load(), base.load()
    x0, x1, y0, y1 = box
    for y in range(y0, y1):
        for x in range(x0, x1):
            plain[x, y] = src[ref_x, y]
    over = Image.new("RGBA", (WIDTH, HEIGHT), CLEAR)
    top = over.load()
    for y in range(y0, y1):
        for x in range(x0, x1):
            if src[x, y] != plain[x, y]:
                top[x + shift, y] = src[x, y]
    return base, over


def derive(sources):
    sheets = {"airmail-mirrored": mirror_airmail(load(sources / "airmail-original.png"))}
    for name, rule in SPLITS.items():
        base, over = split(load(sources / f"{name}.png"), **rule)
        sheets[f"{name}-base"] = base
        sheets[f"{name}-{'clef' if name == 'music' else 'figure'}"] = over
    return sheets


def write(sources=SOURCES, out=DERIVED):
    out.mkdir(parents=True, exist_ok=True)
    for name, image in derive(sources).items():
        image.save(out / f"{name}.png")


if __name__ == "__main__":
    write()
