ROOM = (20, 20)
AMAURA_HEAD = (7, 2, 20, 17)
AMAURA_BUST = (4, 2, 24, 20)
AMAURA_ASLEEP = (4, 10, 24, 29)
AMAURA_PROFILE = (11, 2, 25, 20)
SPECS = {
    "krabby": {
        "species": "0098",
        "program": "claude",
        "icon": ("still-0.png", 0),
        "variants": {
            "krabby-18": (("still-0.png", 0), 1),
            "krabby-36": (("still-0.png", 0), 2),
            "sleep-19x14": (("sleep.png", 0), 1),
        },
        "walk": {"file": "walk-6.webp", "ms": (140, 140, 140, 140), "left": (0, 2, 3, 2)},
        "states": {
            "working": {"file": "idle-0.webp", "frames": (0, 1), "ms": (500, 500), "still": ("still-0.png", 0)},
            "blocked": {"file": "attack-0.webp", "frames": (2, 3, 4), "ms": (140, 140, 280), "still": ("attack-0.webp", 2)},
            "done": {"file": "sleep.webp", "frames": (0, 1), "ms": (500, 583), "still": ("sleep.png", 0)},
        },
    },
    "amaura": {
        "species": "0698",
        "program": "agy",
        "icon": ("still-0.png", 0, AMAURA_HEAD),
        "variants": {
            "amaura-18": (("still-0.png", 0, (5, 2, 23, 17)), 1),
            "amaura-36": (("still-0.png", 0, (5, 2, 23, 17)), 2),
            "sleep-19x14": (("sleep.png", 0, (4, 10, 23, 24)), 1),
        },
        "walk": {"file": "walk-6.webp", "ms": (133, 167, 133, 167), "left": (0, 0, 0, 0)},
        "states": {
            "working": {"file": "idle-0.webp", "frames": (0, 1), "ms": (600, 300), "still": ("still-0.png", 0), "window": AMAURA_BUST},
            "blocked": {"file": "idle-2.webp", "frames": (0, 1), "ms": (133, 167), "still": ("idle-2.webp", 1), "window": AMAURA_PROFILE},
            "done": {"file": "sleep.webp", "frames": (0, 1), "ms": (500, 583), "still": ("sleep.png", 0), "window": AMAURA_ASLEEP},
        },
    },
}
