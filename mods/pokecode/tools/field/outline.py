import numpy as np


def profile(length, base, spans):
    out = np.full(length, base)
    for a, b, depth in spans:
        out[max(a, 0) : min(b, length)] = depth
    return out


def anchored(length, anchors):
    xs, values = zip(*anchors)
    return np.rint(np.interp(np.arange(length), xs, values)).astype(int)


def levels(length, segments):
    out = np.zeros(length, dtype=int)
    for a, b, depth in segments:
        out[a:b] = depth
    return out


def wobble(rng, length, spread, low=2, high=5):
    out = np.zeros(length, dtype=int)
    x = 0
    while x < length:
        run = rng.randint(low, high)
        out[x : x + run] = rng.randint(-spread, spread)
        x += run
    return out
