# Credits

PokeCode is a fan project. Pokémon and its names, characters and artwork are © Nintendo / Creatures / GAME FREAK. It is not affiliated with or endorsed by Nintendo, Creatures, GAME FREAK, The Pokémon Company, Anthropic, Google or Herdr.

The code in this repository is MIT (see [LICENSE](LICENSE)). The art is not covered by that licence. Each source below keeps its own terms. Much of the art has no stated permission and is included as fan work (see [NOTICE.md](NOTICE.md)). The only songs are eight example songs that their authors allow to share; [songs/README.md](songs/README.md) names each author and licence.

The detailed credits are the source of truth: [`mods/pokecode/CREDITS.md`](mods/pokecode/CREDITS.md) lists every species with its contributors, every contributor link, every commit and every derived file. This page is the summary.

## Art sources

| Material | Source | Terms |
| --- | --- | --- |
| Creature sprites | [PMDCollab/SpriteCollab](https://github.com/PMDCollab/SpriteCollab) at commit `1fe2c7c054fb9bb2ba492eb4a96288c229176348`, and its contributors | CC BY-NC 4.0 or PMDCollab licence terms per contributor, non-commercial, with credit; CHUNSOFT original game art is not licensed for redistribution |
| Agent-page portraits and the Mareep window logo | SpriteCollab portraits via pokesurvivor.com | CC BY-NC 4.0, non-commercial, with credit; for the Pokémon art, no permission stated; included as fan work, see NOTICE |
| Box icons | [PokéSprite](https://github.com/msikma/pokesprite) at commit `c5aaa610ff2acdf7fd8e2dccd181bca8be9fcb3e` | code MIT; the images are © Nintendo / Creatures / GAME FREAK |
| Interface icons, trainer overworld sheet, cursor hands, tag frames, field autotiles, battle transitions | fan game Pokémon Iberia v2.03 | its readme names no artists and states no terms; art: Nintendo; no permission stated; included as fan work, see NOTICE |
| Menu, Camp and Chat button icons, window frames | fan game Pokémon Indigo v4.0.2 | its own credits apply; no permission stated; included as fan work, see NOTICE |
| Trainer, Team, Map, Home, Files, Changes, Gallery, PRs, Containers and Terminal button icons | an item icon sheet supplied by the maintainer (source not recorded) | original owners; no permission stated; included as fan work, see NOTICE |
| Progress page status icons | an icon sheet supplied by the maintainer (origin not recorded) | art: Nintendo / Creatures / GAME FREAK; no permission stated; included as fan work, see NOTICE |
| HP bars | Pokémon Black 2 / White 2 HP bar sheet ripped by GameMaster12 | the ripper says "No credit needed"; the art is © Nintendo / Creatures / GAME FREAK; no permission stated; included as fan work, see NOTICE |
| Layout preview sketch (`layouts/pokecode.svg`) | no credit file names its author; a sketch of the layout made of flat rectangles | not recorded |
| Field tileset | ETS v2.5 from the PokéCommunity "ETS" resource thread | the thread states no licence; included as fan work, see NOTICE. Credited there: Bhagya Jyoti, Floofy Panther, Ultimo Spriter, Shiney570, Wesley FG, Klein Studio, Jax Luxray, Tyranitar Dark, Warox, Rising Tempest, Dark Darkrai, Juliorain |
| Trainer portraits and roster | official artwork via Bulbapedia / Bulbagarden Archives (The Pokémon Company, Ken Sugimori and Game Freak artists) | © Nintendo / Creatures / GAME FREAK; no permission stated; included as fan work, see NOTICE |
| Trainer map sprites | Pokémon Indigo and Pokémon Insurgence sheets, plus web sources (EeveeExpo packs, DiegoWT, zender1752 and others, listed in the long credits) | each author's terms apply; where an author states none, no permission is stated; included as fan work, see NOTICE |
| Window frame catalogue (123 frames) | Pokémon Essentials v21.1, Pokémon Indigo, Pokémon Iberia, Pokémon Insurgence v1.2.7, Pokémon Zeta v1.5.5.2 | the games' art is © Nintendo / Creatures / GAME FREAK; each pack's own credits apply; no permission stated; included as fan work, see NOTICE |
| Markdown paper mails | Pokémon Black 2 / White 2 mail sheet ripped by redblueyellow (The Spriters Resource, "No credit needed"), and AIRMAIL from Pokémon Essentials v21.1 | game art © Nintendo / Creatures / GAME FREAK; Essentials pack CC BY-NC-SA 4.0; for the game art, no permission stated; included as fan work, see NOTICE |
| Power Green font | © 2020 Marin H., tweaked by Maruno 2022, from Pokémon Essentials v21.1 | no permission stated; included as fan work, see NOTICE |
| Pixelify Sans font | The Pixelify Sans Project Authors, from [google/fonts](https://github.com/google/fonts) at commit `7af0d90b4d532ffa4b041937b560c6df4e7b1e95` | SIL OFL 1.1 (`mods/pokecode/fonts/OFL.txt`) |
| Black 2 / White 2 and Black / White Unova route maps | Bulbagarden Archives map renders | game art © Nintendo / Game Freak; not included in this repository |
| Sounds | Pokémon Essentials v21.1 (Maruno and contributors) | audio © Nintendo / Creatures / GAME FREAK; no permission stated; included as fan work, see NOTICE |
| PokeCode interface art | Krabby (0098) and Amaura (0698) sprites from the species table, pixel glyphs drawn by `tools/ui/glyphs.py` | the glyphs are original; Pokémon, Krabby and Amaura are © Nintendo / Creatures / GAME FREAK; for the Pokémon art, no permission stated; included as fan work, see NOTICE |

## Maps

The generated maps and camps under `mods/pokecode/assets/field/` are built locally from tilesets and autotiles of these packs: ETS v2.5, Pokémon Essentials v21.1 and the fan games Pokémon Iberia v2.03, Pokémon Indigo v4.0.2, Pokémon Insurgence v1.2.7 and Pokémon Zeta v1.5.5.2. Camps also use the Iberia smoke frames. The maps rendered from Pokémon Iberia and from Black 2 / White 2 are not in this repository. For the generated maps and camps there is no permission stated; included as fan work, see NOTICE.

## Credits not yet merged

Some credits are written but not yet merged into `mods/pokecode/CREDITS.md`. They live in `mods/pokecode/tools/credit-notes/` and are part of the credits of this repository:

- `camps.md`: the packs, ground autotiles, smoke frames and shelters behind the camp looks
- `maps.md`: the packs behind the generated maps and the Iberia route maps
- `trainers.md`: trainer sprite entries added since the long credits were last updated
- `b2w2.md`, `transitions.md` and `pokecode.md`: notes on the maps that are not included, the screen transitions and the interface art

## Code and tools

| Material | Source | Terms |
| --- | --- | --- |
| Diagrams in the workbench markdown viewer | [Mermaid](https://github.com/mermaid-js/mermaid) 11.17.2, vendored as `mods/pokecode/tools/mermaid/mermaid.min.js` | MIT (`mods/pokecode/tools/mermaid/LICENSE-mermaid.txt`) |
| File icons in the workbench | [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) | MIT (`mods/pokecode/assets/ui/file-icons/LICENSE-material-icon-theme.txt`) |
| Chat engine dependencies | `@anthropic-ai/claude-agent-sdk` and `ws` (see `daemon/package.json`) | their own licences |
| Containers view (`mods/pokecode/features/bench/containers.js`) | adapted from the containers mod of [Herdr](https://github.com/herdrdev/herdr-app), and changed for PokeCode | Apache License 2.0 ([LICENSE-APACHE-2.0.txt](LICENSE-APACHE-2.0.txt)) |
| Herdr, Claude Code and Antigravity | Herdr; Anthropic; Google | their own licences; they are not included here |
| Herdr app icon in the README (`docs/brand/herdr-icon.png`) | taken from `Herdr.app` | Herdr's own; shown only to name the app PokeCode runs in |
| Claude Code icon in the README (`docs/brand/claude-code-icon.png`) | taken from the Claude Code VS Code extension | Anthropic's own; shown only to name the tool PokeCode works with |
| Antigravity logo in the README (`docs/brand/antigravity-icon.png`) | taken from [antigravity.google](https://antigravity.google) | Google's own; shown only to name the tool PokeCode works with |

## Screenshots

The pictures in `docs/captures/` and `preview.png` are screenshots of PokeCode. The art shown in them stays under the terms of its own source above.

## Removal

If your work is listed here and you want it credited differently or removed, [open an issue](https://github.com/ManguitoDeveloper/pokecode-herdr/issues) and it will be changed promptly.
