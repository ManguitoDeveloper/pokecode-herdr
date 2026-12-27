from PIL import Image

import looks
import parts

TILE = looks.TILE
FALLBACKS = ("tent", "cave")

SHELTERS = {
    "tent": {"parts": ["tent-green"], "foot": 3, "door": 0.5},
    "igloo": {"parts": ["igloo"], "foot": 2, "door": 0.5},
    "cave": {"parts": ["cave-brown"], "foot": 2, "door": 0.5},
    "cave-sand": {"parts": ["cave-sand"], "foot": 2, "door": 0.5},
    "cabin": {"parts": ["cabin-teal"], "foot": 3, "door": 0.24},
    "cottage": {"parts": ["cottage-orange"], "foot": 3, "door": 0.26},
    "hut": {"parts": ["hut-thatch"], "foot": 3, "door": 0.3},
    "cabanas-4": {"parts": ["cabana-red", "cabana-green", "cabana-yellow", "cabana-blue"], "foot": 2, "door": 0.5},
    "cabanas-2": {"parts": ["cabana-red", "cabana-blue"], "foot": 2, "door": 0.5},
    "cabana": {"parts": ["cabana-yellow"], "foot": 2, "door": 0.5},
    "pavilion-green": {"parts": ["pavilion-green"], "foot": 3, "door": 0.38},
    "pavilion-blue": {"parts": ["pavilion-blue"], "foot": 3, "door": 0.38},
    "gazebo": {"parts": ["gazebo-moorish"], "foot": 3, "door": 0.5},
    "truck": {"parts": ["truck-food"], "foot": 2, "door": 0.74},
    "truck-small": {"parts": ["truck-cargo"], "foot": 2, "door": 0.5},
}


def chain_of(look, ground_class):
    names = list(look.shelter.get(ground_class, look.shelter["default"]))
    return names + [name for name in FALLBACKS if name not in names]


def art_of(library, name):
    pieces = [library.trimmed(library.sprite(item).image)[0] for item in SHELTERS[name]["parts"]]
    sheet = Image.new("RGBA", (sum(piece.width for piece in pieces), max(piece.height for piece in pieces)))
    left = 0
    for piece in pieces:
        sheet.alpha_composite(piece, (left, sheet.height - piece.height))
        left += piece.width
    return sheet


def describe(library, name):
    spec = SHELTERS[name]
    image = art_of(library, name)
    cols = -(-image.width // TILE)
    rows = -(-image.height // TILE)
    return {
        "id": name,
        "image": image,
        "cols": cols,
        "rows": rows,
        "foot": spec["foot"],
        "x": (cols * TILE - image.width) // 2,
        "y": rows * TILE - image.height,
        "door": round((cols * TILE - image.width) // 2 + spec["door"] * image.width),
    }
