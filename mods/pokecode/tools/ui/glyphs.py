import argparse
from pathlib import Path

MOD = Path(__file__).resolve().parents[2]
OUT = MOD / "assets" / "ui" / "glyphs"
ON = "#"
OFF = "."
HEAD = '<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" shape-rendering="crispEdges">'
CELL = '<rect x="{x}" y="{y}" width="1" height="1" fill="currentColor"/>'

CHECK = (
    "..........##",
    ".........###",
    "........###.",
    ".......###..",
    "##....###...",
    "###..###....",
    ".######.....",
    "..####......",
    "...##.......",
)
CROSS = (
    "##......##",
    "###....###",
    ".###..###.",
    "..######..",
    "...####...",
    "...####...",
    "..######..",
    ".###..###.",
    "###....###",
    "##......##",
)
PERSON = (
    "....####....",
    "...######...",
    "...######...",
    "...######...",
    "....####....",
    "............",
    "..########..",
    ".##########.",
    "############",
    "############",
    "############",
)
MIC = (
    "...####...",
    "..######..",
    "..######..",
    "..######..",
    "..######..",
    "#.######.#",
    "#.######.#",
    "#..####..#",
    ".#......#.",
    "..######..",
    "....##....",
    "....##....",
    "..######..",
)

NOTE = (
    "...######",
    "...######",
    "...##..##",
    "...##...#",
    "...##....",
    "...##....",
    "...##....",
    ".####....",
    "#####....",
    "#####....",
    ".###.....",
)
TICK = (
    "......##",
    ".....##.",
    "##..##..",
    ".####...",
    "..##....",
)
BAR = ("######", "######")
PLUS = (
    "...##...",
    "...##...",
    "...##...",
    "########",
    "########",
    "...##...",
    "...##...",
    "...##...",
)
MINUS = ("########", "########")


def drawn(width, height, inside):
    return tuple("".join(ON if inside(x + 0.5, y + 0.5) else OFF for x in range(width)) for y in range(height))


def wedge(width, height):
    half = width / 2
    rows = []
    for row in range(height):
        reach = max(1, int(half * (height - row - 0.5) / height + 0.5))
        rows.append((OFF * (int(half) - reach) + ON * (reach * 2) + OFF * (int(half) - reach)))
    return tuple(rows)


def transposed(rows):
    return tuple("".join(column) for column in zip(*rows))


def flipped(rows):
    return tuple(reversed(rows))


def mirrored(rows):
    return tuple(row[::-1] for row in rows)


def sun():
    def inside(x, y):
        dx, dy = abs(x - 8), abs(y - 8)
        disc = dx * dx + dy * dy <= 3.7**2
        cardinal = (dx <= 1 and dy >= 5.5) or (dy <= 1 and dx >= 5.5)
        diagonal = 4 <= dx <= 6 and 4 <= dy <= 6
        return disc or cardinal or diagonal

    return drawn(16, 16, inside)


def moon():
    def inside(x, y):
        body = (x - 8) ** 2 + (y - 8) ** 2 <= 6.6**2
        bite = (x - 11) ** 2 + (y - 5) ** 2 <= 5.5**2
        return body and not bite

    return drawn(16, 16, inside)


def box(mark=(), left=0, top=0, side=12):
    inked = {(left + x, top + y) for y, row in enumerate(mark) for x, cell in enumerate(row) if cell == ON}
    return drawn(side, side, lambda x, y: int(x) in (0, side - 1) or int(y) in (0, side - 1) or (int(x), int(y)) in inked)


def with_bar(triangle):
    return tuple(row + "." + "##" for row in triangle)


def shuffle():
    inked = set()
    for start, end in ((1, 7), (7, 1)):
        inked |= {(x, start) for x in range(0, 4)} | {(x, end) for x in range(9, 11)}
        step = 1 if end > start else -1
        inked |= {(3 + i, start + step * i) for i in range(7)}
        inked |= {(11, end - 1), (11, end), (11, end + 1), (12, end)}
    return drawn(13, 9, lambda x, y: (int(x), int(y)) in inked)


def glyph_set():
    down = wedge(12, 8)
    right = transposed(down)
    play_head = transposed(wedge(10, 6))
    return {
        "cursor-right": right,
        "cursor-left": mirrored(right),
        "cursor-down": down,
        "cursor-up": flipped(down),
        "check": CHECK,
        "cross": CROSS,
        "more": wedge(10, 6),
        "sun": sun(),
        "moon": moon(),
        "person": PERSON,
        "mic": MIC,
        "box": box(),
        "box-checked": box(TICK, 2, 4),
        "box-partial": box(BAR, 3, 5),
        "play": transposed(wedge(10, 8)),
        "pause": (".###..###.",) * 10,
        "next": with_bar(play_head),
        "prev": mirrored(with_bar(play_head)),
        "shuffle": shuffle(),
        "note": NOTE,
        "plus": PLUS,
        "minus": MINUS,
    }


def svg(rows):
    cells = [CELL.format(x=x, y=y) for y, row in enumerate(rows) for x, mark in enumerate(row) if mark == ON]
    return "\n".join([HEAD.format(w=len(rows[0]), h=len(rows)), *cells, "</svg>"]) + "\n"


def build(out):
    out.mkdir(parents=True, exist_ok=True)
    written = []
    for name, rows in glyph_set().items():
        target = out / f"{name}.svg"
        target.write_text(svg(rows), encoding="utf-8")
        written.append(target)
    return written


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()
    for target in build(args.out):
        print(target)


if __name__ == "__main__":
    main()
