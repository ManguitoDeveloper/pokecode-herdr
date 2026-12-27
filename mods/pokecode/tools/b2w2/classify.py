import json
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
SAMPLES = HERE / "exemplars.json"
CLASSES = ("ground", "tall", "bridge", "tree", "water", "cliff", "structure", "void")
WALKABLE = ("ground", "tall", "bridge")
CLEAN = ("ground",)
UNKNOWN = -1
VOID = CLASSES.index("void")
SOLID_MIN = 0.5
REACH = 0.045
NEIGHBOURS = ((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1))
SETTLE_ROUNDS = 4
DENOISE_VOTES = 6


def index_of(names):
    return np.array([CLASSES.index(name) for name in names], dtype=np.int16)


WALK_TABLE = np.array([name in WALKABLE for name in CLASSES], dtype=bool)
CLEAN_TABLE = np.array([name in CLEAN for name in CLASSES], dtype=bool)


def load_samples(path=SAMPLES):
    payload = json.loads(Path(path).read_text(encoding="utf-8"))
    centres = np.array([s["features"] for s in payload["samples"]], dtype=np.float32)
    return centres, index_of([s["class"] for s in payload["samples"]])


def nearest(features, centres, classes, reach=REACH):
    flat = features.reshape(-1, features.shape[-1])
    distance = (flat**2).sum(axis=1)[:, None] - 2 * np.einsum("ij,kj->ik", flat, centres) + (centres**2).sum(axis=1)[None, :]
    found = classes[distance.argmin(axis=1)].astype(np.int16)
    found[distance.min(axis=1) > reach] = UNKNOWN
    return found.reshape(features.shape[:-1])


def settle(labels):
    labels = labels.copy()
    for _ in range(SETTLE_ROUNDS):
        unknown = labels == UNKNOWN
        if not unknown.any():
            break
        votes = neighbour_votes(labels)
        winner = votes.argmax(axis=0).astype(np.int16)
        labels = np.where(unknown & (votes.max(axis=0) > 0), winner, labels)
    return np.where(labels == UNKNOWN, CLASSES.index("structure"), labels)


def neighbour_votes(labels):
    padded = np.pad(labels, 1, constant_values=UNKNOWN)
    rows, cols = labels.shape
    stack = np.stack([padded[1 + dy : 1 + dy + rows, 1 + dx : 1 + dx + cols] for dy, dx in NEIGHBOURS])
    return np.stack([(stack == k).sum(axis=0) for k in range(len(CLASSES))])


def denoise(labels):
    votes = neighbour_votes(labels)
    winner = votes.argmax(axis=0).astype(labels.dtype)
    swayed = (votes.max(axis=0) >= DENOISE_VOTES) & (winner != labels)
    return np.where(swayed, winner, labels)


def classify(features, solid, centres, classes, reach=REACH):
    labels = nearest(features, centres, classes, reach)
    labels = settle(np.where(solid < SOLID_MIN, VOID, labels))
    return denoise(labels).astype(np.int16)
