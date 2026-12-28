# Drawing a camp

A camp is a 12 x 8 tile map (384 x 256 px) drawn in the map builder, bundled, and turned into a camp kit by `campmap.py`.

## The loop, from a layout to the six grounds

In the map builder repo (`MAP_BUILDER_HOME` and `MAP_BUILD_DIR` set, see its `scripts/maps/README.md`):

```sh
pnpm maps:check ranger && pnpm maps:build ranger
```

Here, with a scratch looks table that lists only the camps you are drawing:

```sh
/usr/bin/python3 -B campmap.py "$MAP_BUILD_DIR/bundle" --only ranger --looks "$MAP_BUILD_DIR/looks.json" --check --sheet "$MAP_BUILD_DIR/sheet.png" --marks
```

It writes nothing in this repo. On the sheet, red squares are blocked tiles, blue ovals seats and pink dots trainers. A scratch table:

```json
{"looks": [{"id": "ranger", "name": "Ranger", "note": "Lookout post", "seed": 7, "focus": [190, 130],
  "shelter": {"default": ["tent"]},
  "pois": [{"name": "board", "prop": "field-ets-bench-wood-s", "side": "below"}]}]}
```

A `prop` that is not drawn is refused with the list of names that are.

## Taking camps in

```sh
/usr/bin/python3 -B ../field/builtin.py <bundle>   # keep the camp's source in map-sources
/usr/bin/python3 -B campmap.py <bundle>            # write its kit and place it on every map
```

Run them in that order: `campmap.py` refuses an owner camp whose source `builtin.py` has not
recorded. Both refuse a layout bundle for a camp the owner edited. A bundle from `pnpm maps:pull` carries `origin: "owner"` and replaces it. Both commands read every camp in the bundle from `looks.json`.

## Commands

```sh
/usr/bin/python3 -B campmap.py <bundle> --check --sheet /tmp/sheet.png --marks   # validate and look, write nothing
/usr/bin/python3 -B campmap.py <bundle>                                          # write kits, then place on every map
/usr/bin/python3 -B campmap.py <bundle> --only campfire
/usr/bin/python3 -B compose.py grounds --out /tmp/camps.png --debug              # every built camp on six grounds
```

`--mod <folder>` works on a copy of the mod, and `--sources` names another `map-sources` folder. A refused camp prints `Blocked:` with the reason and changes nothing.

## Ground

- Paint one floor brush and nothing under it: `dirt`, `sand`, `lawn` or `flagstone`. `floors` names one per ground class (`grass teal sand earth snow stone`) or a `default`.
- `cells` marks the painted tiles, those under water included. Any outline works, with notches, holes and one-tile paths, except a lone tile with no neighbour above, below or beside it. A one-tile path is drawn thin.
- Dirt takes its colour from earth, snow and stone; sand from sand; lawn from grass; flagstone is always grey.

## Pieces

- Every piece stays inside the 12 x 8 tiles. `x y w h` is the box of its picture, and `file` and `cap` are both `w x h` pictures.
- `base` is the foot line in pixels: lower on screen is drawn in front. The builder takes the lowest solid row of the picture, so a soft shadow does not count. Pixels in `cap` hide trainers behind them.
- A flat detail (scorch, pebbles, tuft) has `base` equal to its `y`: it is baked into the ground and blocks nothing.
- `blocked` marks the tiles nothing may stand on.
- Pieces that are at least 30 % leaf green are whitened on snow.

## What moves

- `fx` in the bundle: an animated WebP (`file`) and a still PNG for Reduce Motion (`still`), both `w x h`.
- Flame and smoke are made here: `"fx": [{"kind": "flame", "prop": "<item>"}]` in `looks.json`. The flame fills the top 22 px of a 1 x 2 tile brazier; smoke rises above the flame.

## Room

The command needs 6 to 9 inside seats, 3 trainer spots, at least 4 places to stand, a free bottom right tile (the exit), and outside seats for the rest of the 18 on all maps. Seats need the floor, clear of every piece. Leave open ground in the middle and keep tall pieces at the back.

## looks.json

One entry per camp id: `name`, `note`, `seed`, `focus` `[x, y]` (where creatures gather), optional `reach` `[near, far]`, `shelter` (a `default` list, optional per ground class), `pois` and `fx`. A point of interest is `{"name", "prop", "side"}` with side `below`, `above`, `left` or `right`; `prop` is the piece's name in the bundle, and a second copy is `item#2`, counted top to bottom, then left to right. An entry that still has `props` is an old hand-written camp; replace it with this short form when its camp is drawn.
