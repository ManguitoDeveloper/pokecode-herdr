<picture>
  <source media="(max-width: 767px)" srcset="docs/brand/banner-phone.webp" />
  <img src="docs/brand/banner.webp" width="100%" alt="PokeCode. An extension for Herdr that turns your coding agents into characters walking on a map." />
</picture>

<p align="center">
  <strong>A Pokémon-flavoured workspace for <a href="https://herdr.dev">Herdr</a>, <a href="https://claude.com/claude-code">Claude Code</a> and <a href="https://antigravity.google">Antigravity</a>.</strong><br />
  Your subagents walk a field map as creatures, and every panel is drawn with game-style windows, frames and menus.<br />
  An unofficial fan project for macOS. It runs inside Herdr, and the chat needs a Claude subscription.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT%20(code%20only)-blue.svg" alt="License: MIT (code only)" /></a>
  <img src="https://img.shields.io/badge/platform-macOS-lightgrey" alt="Platform: macOS" />
  <img src="https://img.shields.io/badge/node-%E2%89%A5%2024-339933" alt="Node >= 24" />
  <img src="https://img.shields.io/badge/for-Claude%20Code-d97757" alt="Claude Code" />
  <img src="https://img.shields.io/badge/for-Antigravity-7fd0ee" alt="Antigravity" />
  <img src="https://img.shields.io/badge/fan%20project-unofficial-ff69b4" alt="Fan project" />
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#requirements">Requirements</a> ·
  <a href="#install">Install</a> ·
  <a href="#key-shortcuts">Shortcuts</a> ·
  <a href="#licence-and-removal">Licence</a>
</p>

<p align="center">
  <img src="docs/captures/field.gif" alt="Ethan sends six subagents to work from the campfire in Cave Lake, and each one gets its own card" />
</p>

<p align="center"><em>Cave Lake, with the Campfire camp. Each creature is a subagent; its card shows the agent, the file it works on and the time.</em></p>

> [!NOTE]
> PokeCode is an unofficial fan project. It is not affiliated with or endorsed by Nintendo, Creatures, GAME FREAK, The Pokémon Company, Anthropic, Google or Herdr. Pokémon and its names, characters and artwork belong to their owners. See [NOTICE.md](NOTICE.md).

## Features

| | |
| --- | --- |
| 🗺️ **Field map** | Every subagent appears as a creature on the map, one species per agent kind, with your trainer by the camp. Its card shows the agent, the file it works on and the time. |
| 💬 **Chat** | Claude Code sessions run in a game-style chat window, with permission cards, streaming replies, cards for the files a reply names, past chats to reopen and optional voice input. A Claude tab opens on its chat; the terminal shows only when you ask for it. |
| 🦕 **Antigravity tabs** | Antigravity chats show in the same window. Type to them, answer their cards, change the mode and reopen older chats. |
| 📁 **Files** | A tree with git marks and a filter, a tabbed editor with split groups, find, go to line and go to file. |
| 📝 **Markdown reader** | Reads `.md` files on Pokémon mail paper, with tables, code and Mermaid diagrams drawn inline. |
| 🔀 **Changes** | What changed in each repo, with diffs, stage, unstage, discard and commit, a problems list and the commit graph. |
| 🖼️ **Gallery** | Your screenshots and downloaded images in boxes. Preview them, copy them or add them to the chat. |
| 🐙 **PRs** | The pull requests that need your review and your own, with files, checks and reviews. You can send a review from here. |
| 🐳 **Containers** | Your Docker containers, with logs, shell, start, restart and stop. |
| 📋 **Progress** | The plan and checklist of the chat you have open, for workspaces that keep them in `.claude` or in `.agents/state`. |
| 📊 **Usage page** | Your Claude usage with game HP bars, also shown in the corner when the chat is hidden. |
| 📻 **Radio** | Plays MP3 files, with filters and a mini-player. Comes with eight free example songs; add your own. |
| 🔔 **Sounds** | Game sounds for agents, chat and menus. They are off at first; one switch turns them on. |

### What works with what

| | Needs |
| --- | --- |
| Field map with creatures | Herdr, and the hook or the plugin (see [INSTALL](INSTALL.md#4-feed-the-creatures)) |
| Claude chat | Claude Code signed in with a Claude subscription. An API key is not used |
| Antigravity tabs | Antigravity's `agy` command; creatures for it need one step per project |
| PRs view | GitHub's `gh` command |
| Containers view | Docker or OrbStack |
| Mermaid diagrams | Google Chrome |
| Voice input | `ffmpeg`, `whisper-cli` and a speech model file |

### Make it yours

Everything here is in the menu (`cmd-shift-m`) or in the bar at the top.

| | |
| --- | --- |
| **Team** | The creature of each agent kind, for Claude Code and for Antigravity, out of 970. Draw a random team if you like. |
| **Map** | 11 maps, or a different one each time: Canyon, Lake, Deep Forest, Cove, Hillside, Meadow, Snow Route, Cave Lake, Mesa, Crater and Town. Tall grass covers the feet of whoever walks through it. |
| **Trainer** | Protagonists, rivals, gym leaders, Elite Four, champions and more, with filters by group and game. |
| **Camp** | 10 camps, from a campfire to a stone plaza. Each one works on every map. |
| **Style** | Glass, Solid or Game UI, each in light and dark. |
| **Frames** | In the Game UI style, a game frame for each kind of box: windows, messages, answers, your own messages, the mini-player, portraits and map cards. |
| **Paper** | 13 mail papers for the markdown reader, or none. |
| **Default space** | The folder PokeCode opens with. |

## Screenshots

All pictures use demo data: an invented account, chats, project, pull requests and containers. They show the Game UI style on the Cave Lake map, with the Campfire camp and Ethan as the trainer.

**The field map.** Six subagents at work, the chat that sent them in the sidebar, and usage in the corner.

| Light | Dark |
| --- | --- |
| ![Field map with six subagents at work, light](docs/captures/field-light.png) | ![Field map with six subagents at work, dark](docs/captures/field-dark.png) |

**A Claude Code chat.** Claude asks before it runs a command, and you answer on the card.

| Light | Dark |
| --- | --- |
| ![Claude Code chat with a permission card, light](docs/captures/chat-light.png) | ![Claude Code chat with a permission card, dark](docs/captures/chat-dark.png) |

**An Antigravity chat,** in a tab next to the Claude one.

| Light | Dark |
| --- | --- |
| ![Antigravity chat in its own tab, light](docs/captures/antigravity-light.png) | ![Antigravity chat in its own tab, dark](docs/captures/antigravity-dark.png) |

**The Workbench.** The changes of a project beside the chat.

| Light | Dark |
| --- | --- |
| ![Workbench with the changes of a file, light](docs/captures/workbench-light.png) | ![Workbench with the changes of a file, dark](docs/captures/workbench-dark.png) |

**The usage page.** What is left of your limits, and the tokens of the last 14 days.

| Light | Dark |
| --- | --- |
| ![Usage page with HP bars, light](docs/captures/usage-light.png) | ![Usage page with HP bars, dark](docs/captures/usage-dark.png) |

### More of the Workbench

| Gallery | Pull requests |
| --- | --- |
| ![Gallery with screenshots and map images](docs/captures/gallery.png) | ![Pull request with its files, checks and reviews](docs/captures/prs.png) |

| Containers | Markdown on mail paper |
| --- | --- |
| ![Containers with their state, beside a compose file](docs/captures/containers.png) | ![Markdown file drawn on a purple mail paper](docs/captures/markdown.png) |

### Selectors

| Team | Trainer |
| --- | --- |
| ![Selector with the creature of each agent kind](docs/captures/creatures.png) | ![Trainer selector with filters](docs/captures/trainers.png) |

| Map | Camp |
| --- | --- |
| ![Map selector](docs/captures/maps.png) | ![Camp selector](docs/captures/camps.png) |

| Frames, by kind of box | Frame selector |
| --- | --- |
| ![List of the boxes that can have their own frame](docs/captures/frames.png) | ![Frame selector with a preview](docs/captures/boxes.png) |

| Paper | Menu |
| --- | --- |
| ![Mail paper selector for the markdown reader](docs/captures/papers.png) | ![Menu with every option](docs/captures/menu.png) |

## How it works

```mermaid
flowchart LR
  CC["Claude Code<br/>Antigravity"] -- "hook: hook/pokecode.mjs" --> ST[("~/.local/state/pokecode")]
  ST --> MOD["Herdr mod<br/>mods/pokecode"]
  MOD -- "starts when needed" --> D["pokecoded<br/>daemon/ · Agent SDK"]
  D -- "chat sessions" --> MOD
```

1. A hook (`hook/pokecode.mjs`), a small script that Claude Code (and, if you want, Antigravity) runs, writes subagent events to `~/.local/state/pokecode`.
2. The Herdr mod (`mods/pokecode`) reads them and shows each subagent as a creature on the field map.
3. `pokecoded`, the chat engine (`daemon/`, Node and the Claude Agent SDK), runs the Claude chat sessions, new and reopened ones included, and follows the Antigravity ones, which keep running in their own terminal. The mod starts it when it needs it. An optional second hook, `hook/pokecode-ask.mjs`, passes Claude's questions to the chat; see [INSTALL](INSTALL.md#4-feed-the-creatures).
4. The Workbench, inside the same mod, gives the files, changes, gallery, PRs and containers views.

| Folder | What it holds |
| --- | --- |
| `layouts/` | the `pokecode` layout |
| `mods/pokecode/` | the Herdr mod, with its art, fonts and helper scripts |
| `mods/pokecode-tab/` | the chat tab mod |
| `themes/` | the two colour themes |
| `daemon/` | the chat engine |
| `hook/` | the Claude Code and Antigravity hook |
| `scripts/harness/` | the script that adds and removes the question hook |
| `keys.json`, `programs.json` | keys to add, and optional program icons |

[RECIPE.md](RECIPE.md) describes the whole thing, including every program it runs and every file it reads.

## Requirements

- macOS on Apple Silicon, with [Herdr](https://herdr.dev) (tested with 0.1.21)
- Node 24 or newer, and pnpm
- Xcode Command Line Tools (`git`, `/usr/bin/python3`)
- Claude Code, signed in with a Claude subscription
- Optional: Antigravity, `gh`, Docker, Google Chrome, Visual Studio Code, Pillow, voice tools

Windows and Linux are not supported. What a port needs is in [PORTING.md](PORTING.md).

## Install

The download is about 130 to 180 MB and takes about 425 MB on disk, in about 9,400 files and folders. The first start unpacks the creature pictures (about 240 MB more, a few seconds to a minute). The chat engine's packages add about 400 MB.

Herdr's own "add layout" copies only the layout and the mods. PokeCode also needs its chat engine, hook, themes and keys, so follow [INSTALL.md](INSTALL.md). In short:

1. Get the files.
2. Copy the mods, layout, themes and chat engine into place.
3. Add the keys and the hook. Your own keys and hooks are kept.
4. Restart Herdr, then press `cmd-shift-l` until PokeCode shows.

[INSTALL.md](INSTALL.md) also covers update, uninstall and troubleshooting.

## Key shortcuts

From [keys.json](keys.json). `herdr-app commands` lists Herdr's own commands, not these.

In the message box, which keys.json does not list: Tab accepts the suggestion Claude made (it goes into the box, not sent). Up and Down go through the messages you sent earlier in this folder, when the box is empty or the caret is at the start or the end of the text.

**Everywhere**

| Keys | Command | What it does |
| --- | --- | --- |
| `cmd-j` | `pokecode.chat` | toggle the chat |
| `cmd-alt-a` | `pane.split` (mod `pokecode`) | split right with a PokeCode pane |
| `cmd-shift-l` | `layout.switch` (Herdr's own) | next layout |

<details>
<summary><strong>In the <code>pokecode</code> layout</strong></summary>

| Keys | Command | What it does |
| --- | --- | --- |
| `cmd-b` | `pokecode.sidebar` | cycle the PokeCode sidebar |
| `cmd-e` | `pokecode.bench-sidebar` | collapse or expand the Workbench sidebar while the Workbench is open |
| `cmd-l` | `pokecode.toggle-terminal` | toggle the terminal |
| `cmd-t` | `pokecode.tab-menu` | open the new tab menu |
| `cmd-enter` | `pokecode.ask-claude` | ask Claude |
| `cmd-shift-m` | `pokecode.menu` | toggle the menu |
| `cmd-shift-u` | `pokecode.usage` | toggle the usage page |
| `cmd-shift-k` | `pokecode.progress` | toggle the progress page |
| `cmd-alt-=` · `cmd-alt--` · `cmd-alt-0` | `pokecode.zoom-in` · `zoom-out` · `zoom-reset` | zoom the field |
| `cmd-shift-e` | `pokecode.files` | files view |
| `cmd-shift-g` | `pokecode.changes` | changes view |
| `cmd-shift-y` | `pokecode.gallery` | gallery view |

</details>

<details>
<summary><strong>In the Workbench</strong></summary>

| Keys | Command | What it does |
| --- | --- | --- |
| `cmd-w` | `pokecode.bench-closetab` | close the tab |
| `cmd-s` | `pokecode.bench-save` | save |
| `cmd-p` | `pokecode.bench-goto` | open the go-to palette |
| `cmd-f` | `pokecode.bench-find` | find |
| `cmd-\` · `cmd-shift-\` | `pokecode.bench-split-right` · `bench-split-down` | split the editor |
| `cmd-1` · `cmd-2` · `cmd-3` | `pokecode.bench-group-1` · `2` · `3` | focus an editor group |
| `cmd-shift-[` · `cmd-shift-]` | `pokecode.bench-tab-prev` · `bench-tab-next` | previous or next tab |
| `cmd-alt-[` · `cmd-alt-]` | `pokecode.bench-view-prev` · `bench-view-next` | previous or next view |

</details>

## What is not included

- **Music from the games.** The radio comes with eight [free example songs](songs/README.md) by other authors. Put your own MP3 files in `~/.config/herdr-app/mods/pokecode/assets/music`.
- **Some maps.** You get the 11 maps that ship with it.
- **Automated tests.** They are not part of this copy. The scripts that build the art are in `mods/pokecode/tools/`; you do not need them to use PokeCode.

## Known limits

- macOS only. It was built and used on one Mac; a second Mac has not been tried.
- New and reopened chats run in PokeCode's chat engine, so Remote Control from a phone does not follow them.
- At most 8 chats run at once. The least recently used idle one closes first and wakes on your next message.

## Licence and removal

The code is [MIT](LICENSE), copyright 2026 Daniel Hernández. **The licence covers the code only.** One file adapted from Herdr is under [Apache 2.0](LICENSE-APACHE-2.0.txt).

> [!WARNING]
> The art and sounds (creature sprites, trainers, tilesets, portraits, frames, icons, fonts, sounds, maps) belong to other people and to the games, and much of it has no stated permission. Every source and its terms are in [CREDITS.md](CREDITS.md) and [NOTICE.md](NOTICE.md).

**Are you a rights holder, or is your work here?** [Open an issue](https://github.com/ManguitoDeveloper/pokecode-herdr/issues) and say which files. They will be credited differently or removed.
