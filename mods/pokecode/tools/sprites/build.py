import argparse
import json
import os
import shutil
import sys
import time
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path

import contact
import credits
import font
import gait
import hand
import icons
import roster
import trainer
import uiicons
from anim import ATTACK, OPTIONAL, SheetError, parse_anim_data, render
from common import BUILD, DENSITY, MOD, TRASH, link_tree, load_config, same_file, sha256_of
from pool import Tracker, Unresolved
from source import FetchError, Repo

SPECIES_REPO = "PMDCollab/SpriteCollab"
WORKERS = 8
KEEP_TRASH = 2
CODE_FILES = ("anim.py", "icons.py", "common.py")
RECOVERABLE = (FetchError, SheetError, OSError, ValueError)


def parse_args():
    parser = argparse.ArgumentParser(description="Build the creature sprites, icons, font and credits")
    parser.add_argument("--check", action="store_true", help="resolve every configured name and icon path, then stop")
    parser.add_argument("--force", action="store_true", help="rebuild species even when their inputs are unchanged")
    parser.add_argument("--no-font", action="store_true", help="leave the font untouched")
    return parser.parse_args()


def configured_entries(config):
    roster = config["teams"]["claude"]
    return [("unknown", roster["unknown"])] + list(roster["kinds"].items())


def resolve_configured(config, tracker):
    specs, problems = {}, []
    for kind, entry in configured_entries(config):
        try:
            specs[kind] = tracker.resolve(entry)
        except Unresolved as error:
            problems.append(f"{kind}: {error}")
    return specs, problems


def gather(spec, repo, icon_repo, pokemon, names, code):
    base = spec["path"]
    xml = repo.get(f"{base}/AnimData.xml")
    if xml is None:
        raise FetchError("no AnimData.xml")
    shadow_size, anims = parse_anim_data(xml)
    files = {}
    for name, anim in anims.items():
        sheet = repo.get(f"{base}/{anim['target']}-Anim.png")
        shadow = repo.get(f"{base}/{anim['target']}-Shadow.png")
        if sheet is None or shadow is None:
            if name in OPTIONAL:
                continue
            raise FetchError(f"no {anim['target']} sheet")
        offsets = repo.get(f"{base}/{anim['target']}-Offsets.png") if name == ATTACK else None
        files[name] = {**anim, "sheet": sheet, "shadow": shadow, "offsets": offsets}
    slug = icons.box_slug(pokemon, spec["dex"], (spec["form"] or "").replace("_", "-"), spec["shiny"])
    icon = icon_repo.get(slug) if slug else None
    credit_file = repo.get(f"{base}/credits.txt")
    inputs = [xml] + [files[name][key] for name in files for key in ("sheet", "shadow")]
    inputs += [files[name]["offsets"] for name in files if files[name]["offsets"]] + ([icon] if icon else [])
    return {
        "xml": xml,
        "shadow_size": shadow_size,
        "anims": files,
        "icon": icon,
        "people": credits.contributors(credit_file.read_text(encoding="utf-8", errors="replace") if credit_file else "", names),
        "digest": sha256_of(code, *[path.read_bytes() for path in inputs]),
    }


def build_species(spec, context):
    try:
        found = gather(spec, context["repo"], context["icon_repo"], context["pokemon"], context["names"], context["code"])
        old = context["old"].get(spec["id"])
        target = context["stage"] / "sprites" / spec["id"]
        live = MOD / "assets" / "sprites" / spec["id"]
        if not context["force"] and old and old["hash"] == found["digest"] and live.is_dir():
            link_tree(live, target)
            return {"spec": spec, "entry": old, "found": found, "changed": False}
        job = {"out": target, "scale": context["scale"], "shadow_size": found["shadow_size"], "anims": found["anims"], "icon": found["icon"]}
        shape = context["procs"].submit(render, job).result()
        entry = {"key": spec["key"], "name": spec["name"], "size": shape["size"], "anchor": shape["anchor"], "form": spec["form"], "shiny": spec["shiny"], "anims": shape["anims"], "hash": found["digest"]}
        return {"spec": spec, "entry": entry, "found": found, "changed": True}
    except RECOVERABLE as error:
        return {"spec": spec, "error": str(error)}


def build_all(specs, context):
    results, started = [], time.time()
    with ProcessPoolExecutor(max_workers=os.cpu_count()) as procs, ThreadPoolExecutor(max_workers=WORKERS) as threads:
        context["procs"] = procs
        for index, result in enumerate(threads.map(lambda spec: build_species(spec, context), specs), 1):
            results.append(result)
            if index % 100 == 0 or index == len(specs):
                print(f"{index}/{len(specs)} species, {time.time() - started:.0f}s", flush=True)
    return results


def live_manifest():
    path = MOD / "assets" / "sprites" / "manifest.json"
    if not path.is_file():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def old_manifest():
    return live_manifest().get("species", {})


def build_extras(config, icon_repo, stage):
    uiicons.build(icon_repo, config["icons"], stage / "sprites")
    placed = trainer.build(config, stage / "sprites")
    placed["roster"] = roster.stage(stage / "sprites")
    placed_hand = None
    try:
        placed_hand = hand.build_set(config, stage / "sprites")
        if placed_hand is None:
            print(f"warning: no source for hand set {config['hand'].get('set', hand.DEFAULT_SET)}; hand skipped", file=sys.stderr)
    except (hand.HandError, OSError) as error:
        print(f"warning: {error}; hand skipped", file=sys.stderr)
    return placed, placed_hand


HAND_CREDITS = {
    "crazy": (
        "Cursor hands from the sheet \"Master/Crazy Hand sprites\" by zillagamer (DeviantArt), file `{source}` with its background removed. "
        "Art: Nintendo; no permission stated; included as fan work, see NOTICE."
    ),
    "iberia": (
        "Cursor hands from the fan game \"Pokémon Iberia\" (storage screen, folder `{source}`). "
        "Art: Nintendo; no permission stated; included as fan work, see NOTICE."
    ),
}


def credit_extras(config, placed, placed_hand):
    return {
        **credits.slot_notes(MOD / "tools" / "credit-notes"),
        "trainer": credits.trainer_credit(placed),
        "hand": hand_credit(placed_hand),
        "ui": uiicons.credit(config["icons"]),
    }


def hand_credit(placed):
    if placed is None:
        return None
    return HAND_CREDITS[placed["set"]].format(source=placed["source"])


def trainer_entry(placed):
    entry = {"size": placed["size"], "anchor": placed["anchor"]}
    if placed.get("roster"):
        entry["roster"] = placed["roster"]
        entry["aliases"] = roster.ALIASES
    return entry


def write_manifest(stage, config, ref, results, placed, placed_hand):
    built = sorted((r for r in results if "entry" in r), key=lambda r: r["spec"]["id"])
    manifest = {
        "version": 2,
        "source": {"repo": SPECIES_REPO, "ref": ref},
        "scale": config["look"]["scale"],
        "density": DENSITY,
        "format": "webp",
        "species": {r["spec"]["id"]: r["entry"] for r in built},
        "trainer": trainer_entry(placed),
        "pool": [r["spec"]["id"] for r in built if not r["spec"]["form"] and not r["spec"]["shiny"]],
        "missing": {
            "species": sorted(r["spec"]["id"] for r in results if "error" in r),
            "icons": [r["spec"]["id"] for r in built if r["found"]["icon"] is None],
        },
    }
    if placed_hand:
        manifest["hand"] = {"scale": placed_hand["scale"], "poses": placed_hand["poses"]}
    manifest = gait.carry_walks(manifest, live_manifest())
    gait.write_manifest(stage / "sprites" / "manifest.json", manifest)
    return manifest


def sprites_changed(stage, results):
    live = MOD / "assets" / "sprites"
    staged = stage / "sprites"
    if not live.is_dir() or any(r.get("changed") for r in results):
        return True
    if {item.name for item in staged.iterdir()} != {item.name for item in live.iterdir()}:
        return True
    return any(not same_file(path, live / path.relative_to(staged)) for path in staged.rglob("*") if path.is_file())


def install_files(stage, names):
    for name in names:
        source = stage / name
        files = [p for p in source.rglob("*") if p.is_file()] if source.is_dir() else [source]
        for path in files:
            destination = MOD / path.relative_to(stage)
            if same_file(path, destination):
                continue
            destination.parent.mkdir(parents=True, exist_ok=True)
            temp = destination.with_name(destination.name + ".part")
            shutil.copy2(path, temp)
            os.replace(temp, destination)


def swap_sprites(stage, stamp):
    live = MOD / "assets" / "sprites"
    TRASH.mkdir(parents=True, exist_ok=True)
    if live.exists():
        os.rename(live, TRASH / f"sprites-{stamp}")
    os.rename(stage / "sprites", live)
    for old in sorted(TRASH.glob("sprites-*"))[:-KEEP_TRASH]:
        shutil.rmtree(old, ignore_errors=True)


def check(config, tracker, icon_repo, repo):
    specs, problems = resolve_configured(config, tracker)
    for kind, spec in specs.items():
        if repo.get(f"{spec['path']}/AnimData.xml") is None:
            problems.append(f"{kind}: {spec['id']} has no sprites at {spec['path']}")
    problems += uiicons.check(icon_repo, config["icons"])
    total = len(configured_entries(config))
    print(f"species resolved {len(specs)}/{total}; icon paths {len(config['icons']['ui'])}")
    for problem in problems:
        print(f"error: {problem}", file=sys.stderr)
    return 1 if problems else 0


def main():
    args = parse_args()
    started = time.time()
    config = load_config()
    repo = Repo(SPECIES_REPO, config["source"]["ref"])
    icon_repo = Repo(icons.REPO, config["icons"]["ref"])
    tracker = Tracker(repo.require("tracker.json"))
    if args.check:
        return check(config, tracker, icon_repo, repo)
    configured, problems = resolve_configured(config, tracker)
    if problems:
        raise SystemExit("\n".join(problems))
    wanted = {tracker.spec(dex)["id"]: tracker.spec(dex) for dex in tracker.pool(config["pool"]["exclude"], config["pool"]["size"])}
    wanted.update({spec["id"]: spec for spec in configured.values()})
    specs = [wanted[key] for key in sorted(wanted)]
    stamp = time.strftime("%Y%m%d-%H%M%S")
    stage = BUILD / f"sprites-{stamp}"
    names = credits.parse_names(repo.require("credit_names.txt").read_text(encoding="utf-8", errors="replace"))
    context = {
        "repo": repo,
        "icon_repo": icon_repo,
        "pokemon": json.loads(icon_repo.require("data/pokemon.json").read_text(encoding="utf-8")),
        "names": names,
        "code": sha256_of(*[(Path(__file__).parent / name).read_bytes() for name in CODE_FILES]),
        "old": old_manifest(),
        "force": args.force,
        "scale": config["look"]["scale"],
        "stage": stage,
    }
    stage.mkdir(parents=True)
    results = build_all(specs, context)
    for result in results:
        if "error" in result:
            print(f"not built {result['spec']['id']} {result['spec']['name']}: {result['error']}", file=sys.stderr)
    placed, placed_hand = build_extras(config, icon_repo, stage)
    manifest = write_manifest(stage, config, repo.ref, results, placed, placed_hand)
    by_id = {r["spec"]["id"]: r for r in results if "entry" in r}
    defaults = [(kind, spec["name"], by_id[spec["id"]]["found"]["people"]) for kind, spec in configured.items() if spec["id"] in by_id]
    rows = [(key, item["spec"]["name"], item["found"]["people"]) for key, item in sorted(by_id.items())]
    (stage / "CREDITS.md").write_text(
        credits.render(repo.ref, icon_repo.ref, font.REF, rows, defaults, credit_extras(config, placed, placed_hand)),
        encoding="utf-8",
    )
    if not args.no_font:
        font.build(stage)
    install_files(stage, ["CREDITS.md"] + ([] if args.no_font else ["fonts"]))
    if sprites_changed(stage, results):
        swap_sprites(stage, stamp)
        print("sprites swapped in")
    else:
        print("sprites unchanged")
    shutil.rmtree(stage, ignore_errors=True)
    contact.render(MOD / "assets" / "sprites", manifest, configured, config)
    print(f"built {len(manifest['species'])} species, missing {manifest['missing']}, hand {'built' if placed_hand else 'skipped'}, {time.time() - started:.0f}s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
