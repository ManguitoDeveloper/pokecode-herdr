from pathlib import Path

from PIL import Image

import preview

WIDTH = 1400


def sheet(image, walk, camp, width=WIDTH):
    shot = preview.annotate(image, walk, camp)
    size = (min(width, shot.width), round(shot.height * min(width, shot.width) / shot.width))
    return shot.convert("RGB").resize(size, Image.LANCZOS)


def save_all(shots, folder):
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    paths = []
    for route, image, walk, camp in shots:
        path = folder / f"route-{route}.png"
        sheet(image, walk, camp).save(path)
        paths.append(path)
    return paths
