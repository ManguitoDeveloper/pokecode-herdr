RECT_SIZE = (12, 8)
CAMP_RECT = (5, 5, *RECT_SIZE)
SLOT_COLUMNS = 5
SLOT_ROWS = 4
SLOT_COUNT = 18
TRAINER_COUNT = 3


def geometry(rect):
    cx, cy, w, h = rect
    slots = [[cx + 1 + 2 * c, cy + 1 + 2 * r] for r in range(SLOT_ROWS) for c in range(SLOT_COLUMNS)][:SLOT_COUNT]
    trainers = [[cx + w - 1, cy + 1 + 2 * i] for i in range(TRAINER_COUNT)]
    return {"rect": list(rect), "slots": slots, "trainers": trainers, "exit": [cx + w - 1, cy + h - 1]}
