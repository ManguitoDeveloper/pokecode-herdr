import re

from anim import ANIMS

LICENCES = {
    "CC_BY-NC_4": "CC BY-NC 4.0",
    "PMDCollab_1": "PMDCollab licence 1",
    "PMDCollab_2": "PMDCollab licence 2",
    "Unspecified": "original game art",
}
MENTION = re.compile(r"^<@!?(\d+)>$")
WEB = re.compile(r"^https?://\S+$")
ETS_ARTISTS = (
    "Bhagya Jyoti",
    "Floofy Panther",
    "Ultimo Spriter",
    "Shiney570",
    "Wesley FG",
    "Klein Studio",
    "Jax Luxray",
    "Tyranitar Dark",
    "Warox",
    "Rising Tempest",
    "Dark Darkrai",
    "Juliorain",
)
UNLISTED = "unlisted contributor"
IBERIA_TERMS = "Art: Nintendo; no permission stated; included as fan work, see NOTICE."
TRAINER_CREDITS = {
    "placeholder": "Original placeholder drawn by `tools/sprites/trainer.py`; no third-party art.",
    "custom": "Sheet {files} supplied by the mod's owner; its terms are not recorded here.",
    "iberia": f"Trainer overworld sprites from the fan game \"Pokémon Iberia\" (folder `Graphics/Characters`), files {{files}}. {IBERIA_TERMS}",
}
SLOTS = (
    (
        "frames",
        "Tag frames",
        f"The agent tag frames are sliced from the HGSS speech windowskins of the fan game \"Pokémon Iberia\" (folder `Graphics/Windowskins`, built by `tools/windowskin/build.py` into `assets/ui/windowskin`). {IBERIA_TERMS}",
    ),
    (
        "maps",
        "Field autotiles: Pokémon Iberia",
        f"The field maps use autotiles from the fan game \"Pokémon Iberia\" (folder `Graphics/Autotiles`). {IBERIA_TERMS}",
    ),
    (
        "transitions",
        "Interface transitions: Pokémon Iberia",
        "Battle transition masks (`assets/ui/transitions/`, battle, battle2, battle4 and image4 series) are derived from the transition graphics `Battle.png`, `battle2.png`, `battle4.png` and `Image4.png` in Pokémon Iberia V2.03 (`Graphics/Transitions/`), thresholded into animated frames locally. The original artists are not named in the download; credit is to the Pokémon Iberia project. Art: Nintendo; no permission stated; included as fan work, see NOTICE.",
    ),
    (
        "trainers",
        "Trainer portraits and roster",
        "Trainer portraits are not built on this machine.",
    ),
    (
        "b2w2",
        "Field maps: Pokémon Black 2 / White 2 and Black / White",
        "Pokémon Black 2 / White 2 and Black / White Unova route map renders (Bulbagarden Archives, game art © Nintendo / Game Freak), used to make field maps that are not included in this repository.",
    ),
)
POKESPRITE_SCOPE = {
    False: "item icons from `items-outline` and Pokémon box icons from `pokemon-gen8`",
    True: "Pokémon box icons from `pokemon-gen8`",
}


def trainer_credit(placed):
    files = ", ".join(f"`{name}`" for name in placed["files"])
    return TRAINER_CREDITS[placed["set"]].format(files=files)


def slot_notes(folder):
    notes = {}
    for key, _, _ in SLOTS:
        path = folder / f"{key}.md"
        if path.is_file():
            notes[key] = path.read_text(encoding="utf-8").strip()
    return {key: note for key, note in notes.items() if note}


def parse_names(text):
    names = {}
    for line in text.splitlines()[1:]:
        parts = line.split("\t")
        if len(parts) < 3:
            continue
        found = MENTION.match(parts[1].strip())
        names[found.group(1) if found else parts[0]] = (parts[0], parts[2].strip())
    return names


def contributors(text, names):
    seen = {}
    for line in text.splitlines():
        parts = line.split("\t")
        if len(parts) < 5 or parts[2] != "CUR" or not set(parts[4].split(",")) & set(ANIMS):
            continue
        found = MENTION.match(parts[1])
        name, contact = names.get(found.group(1) if found else parts[1], (UNLISTED, ""))
        seen.setdefault((name, parts[3]), contact if WEB.match(contact) else "")
    return [{"name": name, "licence": licence, "contact": contact} for (name, licence), contact in seen.items()]


def describe(people):
    return "; ".join(f"{p['name']} ({LICENCES.get(p['licence'], p['licence'])})" for p in people) or UNLISTED


def render(source, icons_ref, font, rows, defaults, extras):
    contacts = {}
    for _, _, people in rows:
        for person in people:
            if person["contact"]:
                contacts[person["name"]] = person["contact"]
    lines = [
        "# Credits",
        "",
        "This mod ships third-party art. Pokémon, their names and artwork are © Nintendo / Creatures / GAME FREAK; this mod is a fan project and is not affiliated with or endorsed by them.",
        "",
        "## Creature sprites: SpriteCollab",
        "",
        f"Sprites come from [PMDCollab/SpriteCollab](https://github.com/PMDCollab/SpriteCollab) at commit `{source}`, shared under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/): non-commercial use, with credit to the artists listed below. Sprites tagged `original game art` are the original Pokémon Mystery Dungeon sprites by CHUNSOFT. The Walk, Idle and Sleep animations are the ones used here; the sprites are sliced, scaled with nearest-neighbour and given a baked shadow.",
        "",
        "### Default team",
        "",
        "| Kind | Species | Contributors |",
        "| --- | --- | --- |",
    ]
    lines += [f"| {kind} | {name} | {describe(people)} |" for kind, name, people in defaults]
    lines += ["", "### Every built species", "", "| Id | Species | Contributors |", "| --- | --- | --- |"]
    lines += [f"| {ident} | {name} | {describe(people)} |" for ident, name, people in rows]
    lines += ["", "### Contributor links", ""]
    lines += [f"- {name}: {contact}" for name, contact in sorted(contacts.items(), key=lambda item: item[0].lower())]
    lines += [
        "",
        "## Interface and box icons: PokéSprite",
        "",
        f"[PokéSprite](https://github.com/msikma/pokesprite) by msikma and contributors, commit `{icons_ref}`: {POKESPRITE_SCOPE[bool(extras.get('ui'))]}. The code is MIT; the images are © Nintendo / Creatures / GAME FREAK.",
        "",
    ]
    if extras.get("ui"):
        lines += ["## Interface icons: Pokémon Iberia", "", extras["ui"], ""]
    lines += [
        "## Field tileset: ETS v2.5",
        "",
        "The field art is cut from ETS v2.5, from the PokéCommunity resource thread \"ETS\" (attachment `ets-v2-5-png.97193`). The thread states no licence. The tileset sheet itself is not in this repository; the art cut from it has no permission stated; included as fan work, see NOTICE. Credits listed by the thread: " + ", ".join(ETS_ARTISTS) + ".",
        "",
        "## Font",
        "",
        f"Pixelify Sans, Copyright 2021 The Pixelify Sans Project Authors, under the SIL Open Font License 1.1 (`fonts/OFL.txt`), from [google/fonts](https://github.com/google/fonts) at commit `{font}`.",
        "",
        "## Trainer",
        "",
        extras["trainer"],
    ]
    if extras.get("hand"):
        lines += ["", "## Hand", "", extras["hand"]]
    for key, heading, default in SLOTS:
        lines += ["", f"## {heading}", "", extras.get(key) or default]
    return "\n".join(lines) + "\n"
