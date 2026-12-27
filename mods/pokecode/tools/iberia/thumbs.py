from pathlib import Path

from PIL import Image

THUMB_WIDTH = 160
THUMB_HEIGHT = 96


def fit(size):
    scale = min(THUMB_WIDTH / size[0], THUMB_HEIGHT / size[1])
    return max(1, round(size[0] * scale)), max(1, round(size[1] * scale))


def make(image):
    return image.convert("RGB").resize(fit(image.size), Image.LANCZOS)


def save(image, path):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    make(image).save(path)
