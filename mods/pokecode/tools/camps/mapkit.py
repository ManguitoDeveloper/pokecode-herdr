import numpy as np

import kit as kitmod
import looks
import parts

TILE = looks.TILE
REACH = (80, 160)
LEAF_SHARE = 0.3
SOLID = 60


def leaf_share(image):
    pixels = np.asarray(image).astype(int)
    solid = pixels[..., 3] > SOLID
    leaf = (pixels[..., 1] > pixels[..., 0] + 6) & (pixels[..., 1] > pixels[..., 2] + 6) & solid
    return leaf.sum() / max(solid.sum(), 1)


def variants_of(image):
    if leaf_share(image) < LEAF_SHARE:
        return {}
    return {ground_class: parts.tinted(image, ground_class) for ground_class in parts.TINTS}


class MapLook(looks.Look):
    def __init__(self, spec, drawing):
        self.id = spec["id"]
        self.name = spec["name"]
        self.note = spec["note"]
        self.shelter = spec["shelter"]
        self.pois = spec["pois"]
        self.focus = spec["focus"]
        self.reach = spec.get("reach", list(REACH))
        self.seed = spec["seed"]
        self.fx = spec.get("fx", [])
        self.floors = drawing["floors"]
        self.drawing = drawing

    def floor_for(self, ground_class):
        return self.floors.get(ground_class, self.floors.get("default"))

    def cells(self):
        return self.drawing["cells"]

    def flats(self, ground_class, library):
        found = []
        for piece in self.drawing["flats"]:
            shown = variants_of(piece["image"]).get(ground_class, piece["image"])
            found.append((shown, piece["x"], piece["y"]))
        return found


class MapKit(kitmod.Kit):
    def __init__(self, look, library):
        self.boxes = {}
        super().__init__(look, library)
        self.fx += look.drawing["moving"]

    def stand(self):
        self.blocked = self.look.drawing["blocked"].copy()
        burning = {spec["prop"] for spec in self.look.fx if spec["kind"] == "flame"}
        for piece in self.look.drawing["pieces"]:
            self.boxes[piece["name"]] = (piece["x"], piece["y"], piece["w"], piece["h"])
            for layer, found in (("image", self.bodies), ("cap", self.caps)):
                self.add(piece, piece[layer], found, piece["name"] in burning)

    def add(self, piece, image, found, keep):
        if image is None or image.getchannel("A").getbbox() is None:
            return
        trimmed, (ox, oy) = self.library.trimmed(image)
        found.append({"name": piece["name"], "stem": piece["stem"], "x": piece["x"] + ox, "y": piece["y"] + oy, "base": piece["base"], "image": trimmed, "variants": variants_of(trimmed), "keep": keep})

    def origin(self, name):
        if name not in self.boxes:
            raise SystemExit(f"{self.look.id}: effect names a piece that is not drawn: {name}")
        x, y, w, _ = self.boxes[name]
        return x + w // 2 - TILE // 2, y
