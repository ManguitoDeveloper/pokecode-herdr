import json

from PIL import Image

import roster
import trainer
import trainer_overrides as store
from common import png_bytes, scaled

ENTRY = "entry.json"


def build(group, folder, label, out):
    entry = roster.import_trainer(group, folder, label, out)
    (out / ENTRY).write_text(json.dumps(entry, separators=(",", ":")), encoding="utf-8")
    return entry


def read_entry(folder):
    return json.loads((folder / ENTRY).read_text(encoding="utf-8"))


def walker_sheet(ident, folder, chosen):
    if chosen is None or not chosen.default_walker:
        for path, _, _ in roster.sheets_in(folder, roster.SHEET_PICKS.get(ident)):
            try:
                roster.window_of(roster.complete(roster.sheet_cells(roster.prepared(roster.read_rgba(path), path.name), path.name), path.name))
            except ValueError:
                continue
            return path
    return None


def strip(sheet, label, window):
    columns = []
    for column in range(trainer.COLS):
        try:
            columns.append(roster.complete(roster.sheet_cells(sheet, label, column), label))
        except ValueError:
            columns.append(columns[0])
    width, height = window[2] - window[0], window[3] - window[1]
    image = Image.new("RGBA", (width * trainer.COLS, height * len(roster.FACING_NAMES)))
    for row, facing in enumerate(roster.FACING_NAMES):
        for column, cells in enumerate(columns):
            image.paste(cells[facing].crop(window), (column * width, row * height))
    return scaled(image, 2)


def sheets(ident, folder, in_mod):
    chosen = store.find(ident)
    if chosen is not None and chosen.sheet is not None:
        return roster.read_rgba(chosen.sheet), roster.read_override_sheet(chosen, ident), chosen.sheet.name
    path = walker_sheet(ident, folder, chosen) if in_mod or chosen is not None else None
    if path is None:
        return trainer.default_sheet(), trainer.default_sheet(), trainer.DEFAULT
    sheet = roster.read_rgba(path)
    return sheet, roster.prepared(sheet, path.name), path.name


def assets(ident, folder, out, in_mod=True):
    raw, keyed, label = sheets(ident, folder, in_mod)
    if label == trainer.DEFAULT:
        window = trainer.WINDOW
    else:
        window = roster.window_of(roster.complete(roster.sheet_cells(keyed, label), label))
    (out / "sheet.png").write_bytes(png_bytes(raw))
    (out / "keyed.png").write_bytes(png_bytes(keyed))
    (out / "walk.png").write_bytes(png_bytes(strip(keyed, label, window)))
