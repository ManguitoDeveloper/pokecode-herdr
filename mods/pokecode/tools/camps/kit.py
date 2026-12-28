import numpy as np

import fx
import looks
import parts

TILE = looks.TILE
COLS = looks.COLS
ROWS = looks.ROWS


class Kit:
    def __init__(self, look, library):
        self.look = look
        self.library = library
        self.bodies = []
        self.caps = []
        self.blocked = np.zeros((ROWS, COLS), dtype=bool)
        self.stand()
        self.bodies.sort(key=lambda body: body["base"])
        self.fx = []
        for spec in look.fx:
            self.fx.append({**self.effect(spec), "base": self.foot(spec["prop"])})

    def stand(self):
        for name, col, row in self.look.props:
            self.place(name, col, row)
        for col, row, w, h in self.look.blocks:
            self.blocked[max(row, 0) : row + h, max(col, 0) : col + w] = True

    def foot(self, name):
        for item in self.bodies:
            if item["name"] == name:
                return item["base"]
        raise SystemExit(f"{self.look.id}: effect names a prop without a body: {name}")

    def effect(self, spec):
        if spec["kind"] == "flame":
            return fx.flame_over(self.library, self.origin(spec["prop"]))
        flames = [item for item in self.fx if item["kind"] == "flame"]
        if flames:
            flame = flames[0]
            return fx.smoke_over((flame["x"], flame["y"], flame["x"] + flame["frames"][0].width, flame["y"] + flame["frames"][0].height))
        return fx.smoke_over(self.bounds(spec["prop"]))

    def origin(self, name):
        for placed, col, row in self.look.props:
            if placed == name:
                return int(col * TILE), int(row * TILE)
        raise SystemExit(f"{self.look.id}: effect names a prop that is not placed: {name}")

    def bounds(self, name):
        boxes = [(item["x"], item["y"], item["x"] + item["image"].width, item["y"] + item["image"].height) for item in self.bodies + self.caps if item["name"] == name]
        if not boxes:
            raise SystemExit(f"{self.look.id}: points of interest name a prop that is not placed: {name}")
        return min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)

    def place(self, name, col, row):
        spec = parts.PARTS[name]
        x0, y0 = int(col * TILE), int(row * TILE)
        height = self.library.box(name)[1][3]
        body = self.library.trimmed_piece(name, "body")
        cap = self.library.trimmed_piece(name, "cap")
        if body is not None:
            image, (ox, oy) = body
            self.bodies.append({"name": name, "x": x0 + ox, "y": y0 + oy, "base": y0 + height, "image": image, "variants": self.library.variants(name, image), "keep": spec.get("keep", False)})
        if cap is not None:
            image, (ox, oy) = cap
            self.caps.append({"name": name, "x": x0 + ox, "y": y0 + oy, "base": y0 + height, "image": image, "variants": self.library.variants(name, image)})
        for i, j in self.library.blocked(name):
            tile_col, tile_row = int(col) + i, int(row) + j
            if 0 <= tile_col < COLS and 0 <= tile_row < ROWS:
                self.blocked[tile_row, tile_col] = True
