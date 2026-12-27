import argparse
from pathlib import Path

from PIL import Image

import essentials
import speech


def visible_box(sheet, size, scale=1):
    sheet = sheet.convert("RGBA")
    left, top, right, bottom = sheet.getchannel("A").getbbox()
    width, height = size
    margins = (left, top, sheet.width - right, sheet.height - bottom)
    canvas = essentials.draw_box(sheet, (width + margins[0] + margins[2], height + margins[1] + margins[3]), scale)
    return canvas.crop((margins[0], margins[1], margins[0] + width, margins[1] + height))


def colour_of(text):
    return tuple(int(text[at : at + 2], 16) for at in (1, 3, 5)) + (255,)


def stitched(pieces, meta, size, fill):
    width, height = size
    edge = meta["edge"]
    corner = meta["corner"]
    canvas = Image.new("RGBA", size, essentials.CLEAR)
    canvas.paste(fill, (edge["left"], edge["top"], width - edge["right"], height - edge["bottom"]))
    strips = {
        "t": ((corner["tl"][0], 0), (width - corner["tr"][0] - corner["tl"][0], edge["top"])),
        "b": ((corner["bl"][0], height - edge["bottom"]), (width - corner["br"][0] - corner["bl"][0], edge["bottom"])),
        "l": ((0, corner["tl"][1]), (edge["left"], height - corner["bl"][1] - corner["tl"][1])),
        "r": ((width - edge["right"], corner["tr"][1]), (edge["right"], height - corner["br"][1] - corner["tr"][1])),
    }
    for name, (at, span) in strips.items():
        canvas.alpha_composite(pieces[name].crop((0, 0, *span)), at)
    places = {"tl": (0, 0), "tr": (width - corner["tr"][0], 0), "bl": (0, height - corner["bl"][1]), "br": (width - corner["br"][0], height - corner["br"][1])}
    for name, at in places.items():
        canvas.alpha_composite(pieces[name], at)
    return canvas


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("sheet", type=Path)
    parser.add_argument("width", type=int)
    parser.add_argument("height", type=int)
    parser.add_argument("out", type=Path)
    parser.add_argument("--scale", type=int, default=1)
    args = parser.parse_args()
    sheet = Image.open(args.sheet)
    visible_box(sheet, (args.width, args.height), args.scale).save(args.out)


if __name__ == "__main__":
    main()
