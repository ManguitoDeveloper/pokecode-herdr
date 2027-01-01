# PokeCode

PokeCode turns Herdr into a Pokémon-flavoured workspace for Claude Code and Antigravity. A field map fills the window, and every subagent walks it as a creature. A sidebar lists your spaces and agents, a chat drawer opens on the right, and a Workbench gives files, changes, pull requests and containers. It is an unofficial fan project; see NOTICE.md.

![PokeCode](preview.png)

## What you see

The `pokecode` layout has two columns: the main column, and a terminal column that is hidden at first.

**Main column**, from the top:

- A strip 12px high that drags the window. There is no title bar; the window buttons sit at 60, 22.
- The PokeCode mod, which fills the rest. Everything below floats over its field map.

**Over the map:**

- **Title box**, top left: the Mareep logo, the name, and a count such as "6 helpers · 1 needs you".
- **Top bar**, 52px: icon buttons for Team, Map, Trainer, Camp and follow on the left; Workbench views, light or dark, the menu and the chat on the right. When the window is narrow, buttons move into a `...` button.
- **Sidebar**, left: 268px open, 56px as a rail, or hidden (`cmd-b` cycles). Header "Herdr" with search and collapse, then Spaces, then Agents grouped as Pinned, Needs you, Done, Working and Idle, with each agent's helpers under it. At the bottom: new tab, rail and settings hints, machines, "Restart chat engine".
- **Field map**: a tile map with a camp. Creatures, your trainer, and a card over a working creature (232 by 176px) with the agent's role, creature, model and effort, project, current file and time.
- **Usage card**, bottom right, 240 by 148px: two HP bars for your Claude limits. It shows while the chat is closed.
- **Chat drawer**, right: 560px wide, can be resized from 480 to 760px. Tabs for Claude Code and Antigravity, the project name, the pages Chat, Usage, Progress, Radio and Terminal, the messages, and the message box with model, effort and permission mode.

**Terminal column**, 584px, hidden until you ask for it (`cmd-l`): a header 141px high, the active terminal tab between two 19px side frames, and a 53px footer.

**Workbench**: files, changes, gallery, pull requests and containers open in place of the map, beside the chat.

**Colours and type.** Themes: `pokecode-light` (background `#f4f5f8`, text `#1f2335`, accent `#2e5cd6`) and `tokyo-night-storm` for dark. UI font Helvetica Neue; pixel text in Power Green, or Pixelify Sans; code in JetBrains Mono, SF Mono or Menlo. Three styles: Glass (default), Solid and Game UI. Dark is the default mode.

## How it behaves

**Agent status**, in the sidebar:

| Status | Word and colour | Bar |
| --- | --- | --- |
| working | "Working", amber | yellow, pulsing; shows the tool being used when known |
| blocked | "Blocked", red | full red; listed under "Needs you". On the map a pulsing `!` |
| done | "Done", blue | full blue. On the map a `✓` |
| idle | "Idle", grey | no bar, row dimmed |

**On the map**

- A subagent starts: a creature leaves the camp and walks out. Its kind of agent picks the species. An unknown kind gets the Helper creature (Ditto).
- While it works it walks and its card updates. Up to 24 helpers are out at once.
- It finishes: it walks back. Team creatures rest at the camp; extra ones fade out.
- Click a creature to open that helper and show its card. Double-click to pet it. Its menu offers Open, Follow or Unfollow, and Peek at its terminal.
- Click the trainer to open the lead's chat.
- Zoom with `cmd-alt-=`, `cmd-alt--` and `cmd-alt-0`. The reduce motion setting of macOS stops the animations.

**Keys and clicks**: `cmd-j` chat, `cmd-shift-m` menu, `cmd-shift-u` usage, `cmd-shift-k` progress, `cmd-shift-e` files, `cmd-shift-g` changes, `cmd-shift-y` gallery, `cmd-enter` ask Claude. The full list is in README.md.

**Chat**: replies stream in. When Claude wants to run something, a card offers to allow it once, allow it for the project, or deny it. A message that starts with `!` runs as a shell command.

**Sound** is off at first.

## Built from

**Layout** (`layouts/pokecode.json`), a row:

- `maincol` (column): `strip` (block, 12px, `window_drag`, mod `pokecode` with `strip: true`), `main` (block, mod `pokecode` with `chrome: true, lift: 12`).
- `termcol` (column, hidden, 584px): `dockhead` (141px, `dock: head`), `dockmid` (row: `dockl` 19px `dock: left`, `term` the active tab, `dockr` 19px `dock: right`), `dockfoot` (53px, `dock: foot`).

**Mods**

- `pokecode`: everything above. Its `props` roles are `strip`, `chrome` with `lift`, and `dock` (`head`, `left`, `right`, `foot`).
- `pokecode-tab`: the page in a Herdr tab that stands for a chat. It offers "Open in PokeCode" and "Copy resume command".

**Herdr's own pieces it uses**: the `menu`, `picker` and `machine-add` mods.

**`herdr` functions**: `agents`, `appHome`, `checking`, `exec`, `fonts`, `focused`, `hc`, `home`, `knownAgents`, `layout`, `machines`, `nextCommand`, `notify`, `panes`, `pickFolder`, `props`, `readTextFile`, `run`, `setShared`, `settings`, `shared`, `spaces`, `terminals`, `theme`, `watchFolder`, `window`, `writeTextFile`.

**Commands it runs**: `agent.focus`, `agent.next`, `agent.prev`, `app.settings`, `layout.hide`, `layout.resize`, `layout.show`, `layout.switch`, `mod.open`, `pane.close`, `pane.focus`, `pane.split`, `space.new`, `space.select`, `space.move`, `space.prev`, `space.next`, `tab.new`, `tab.select`, `tab.rename`, `tab.prev`, `tab.next`, `tab.close`, `terminal.peek`, `terminal.pin`, `terminal.kill`.

**Beside Herdr**

- `daemon/` (`pokecoded`): the chat engine, Node 24, using `@anthropic-ai/claude-agent-sdk` and `ws`. The mod starts it with `hc run --bg` through `/bin/zsh -lic`.
- `hook/pokecode.mjs`: the script Claude Code and Antigravity run; it writes JSON records in `~/.local/state/pokecode`. In a Herdr terminal it also adds one line to each prompt you send to Claude Code: whether the Progress page is open.

**Art**: creature sprites (SpriteCollab), trainers, 11 generated maps and 10 camps, window frames, mail papers, sounds and two fonts. Sources and terms: NOTICE.md and CREDITS.md.

### Programs it runs

The mod and the engine run programs on your Mac, with your own rights.

| Group | Programs | When |
| --- | --- | --- |
| Herdr | `hc` | start the engine |
| Claude and Antigravity | the Claude Code program that comes with the Agent SDK, `claude` in terminal tabs, `agy` | chats, usage, model lists |
| Git and GitHub | `git`, `gh` | changes, commits, project names; pull requests |
| Containers | `docker`, `open` (to start OrbStack) | Containers view |
| Your project's own tools | `node_modules/.bin/eslint` and `tsc`, run with `nice`; `node --version` | the problems list, the terminal chips |
| Shell | `/bin/sh`, `/bin/zsh` | helper one-liners, and your `!` commands |
| Helper scripts | `/usr/bin/python3` (save a file, scan chats, zoom pictures, album covers, diagrams), `osascript` (paste and copy images, play music) | |
| macOS tools | `ps`, `pgrep`, `pkill`, `find`, `stat`, `test`, `cat`, `od`, `head`, `tail`, `ls`, `mkdir`, `mv`, `cp`, `rm`, `rmdir`, `chmod`, `touch`, `realpath`, `xattr`, `trash`, `sips`, `qlmanage`, `open`, `defaults`, `mdls` | files, pictures, settings, processes |
| Optional | `code`, Google Chrome (without a window, for Mermaid diagrams), `ffmpeg`, `whisper-cli` | editor, diagrams, voice |

Things that run code from your project: opening a code file in the Workbench starts that project's own `eslint` by itself on its changed files, `tsc` runs only on a key press, and a commit from the Workbench runs the repository's git hooks. Open only projects you trust, or list them in `readOnlyRepos`: `eslint` does not start there by itself.

### What it keeps and changes

- "Allow for this project" makes Claude save the rule in the project's `.claude/settings.local.json`.
- The last 500 typed messages, `!` commands included, are kept as plain text on your Mac, readable only by your user.
- Renaming a chat also renames the session that Claude Code saved.
- Voice input records to a temporary file, turns it into text on your Mac, then deletes it.
- On first start, with an account it does not know yet, the engine opens Claude in your home folder with your own settings, so your hooks can run.

### Files it reads outside its own folder

- `~/.local/state/pokecode/`: its own records, engine settings, logs, saved terminal screens.
- `~/.claude/`: running sessions, chat transcripts (`projects/`), plans, settings, installed plugins, commands, skills and agent files. Also `~/.claude.json`, to see which folders you trust.
- `.claude/` and `.agents/` inside your projects.
- `~/.gemini/antigravity-cli/`: Antigravity's chat records.
- The folders and repositories you open in the Workbench or attach to a chat.
- Your screenshots folder and `~/Downloads`, for the gallery.
- The clipboard, when you paste.
- The list of running processes. To match a Claude session to its terminal, it asks `ps` for those processes' environment variables.
- macOS settings for reduce motion and the screenshot folder.

It writes inside its mod folder, in `~/.local/state/pokecode/`, and the files you save, stage, discard or commit in the Workbench. A chat can change whatever you allow Claude to change.

### Network

- The mod talks only to the engine, on `127.0.0.1`.
- The engine listens only on `127.0.0.1` and asks for a secret token.
- Claude chats and usage go to Anthropic, through Claude Code. Antigravity goes to Google, through `agy`.
- The pull requests view talks to GitHub through `gh`, and sends a review only when you press the button.
- Installing the engine downloads packages from the npm registry.
- The scripts under `mods/pokecode/tools/` that build art download from the internet when a maintainer runs them by hand. The app does not run those.

PokeCode itself sends no usage data. Claude Code, Antigravity, `gh` and Herdr follow their own settings.

## Watch out

- **Herdr's copy step brings only `layouts/` and `mods/`.** It does not bring the two themes in `themes/`, the chat engine in `daemon/`, the hook in `hook/`, or the keys in `keys.json`. Without the engine the chat says it is not running. Without the hook no creature appears. See INSTALL.md.
- **Do not rename the mods.** The paths `mods/pokecode/` are written into the code and into `programs.json`. The engine also expects the default home, `~/.config/herdr-app`.
- Use one feeder only: the hook or the manguito-code-agency plugin. Both write the same files.
- The hook's Antigravity command uses a path relative to the project, so that setup is per project.
- A chat needs a Claude subscription sign-in. An API key is refused. A folder must be trusted in Claude Code first.
- `/usr/bin/python3` needs the Xcode Command Line Tools. Zoom and pixel-sharp pictures also need Pillow.
- Herdr's own "add layout" does not copy the example songs in `songs/`. The radio is empty until you copy them (INSTALL.md, step 2.6) or add your own MP3 files and press "Refresh songs".
- The first copy is large: about 130 to 180 MB to download and 425 MB on disk, in about 9,400 files and folders, plus 400 MB of engine packages. The first start unpacks the creature pictures with `/usr/bin/python3`, about 240 MB more.
- macOS on Apple Silicon only, tested with Herdr 0.1.21. A second Mac has not been tried.

## Done when

1. `herdr-app check` finishes without an error for `mods/pokecode` and `mods/pokecode-tab`.
2. `layout.switch {name: "pokecode"}` shows the map, the title box and the sidebar.
3. `cmd-j` opens and closes the chat.
4. The sidebar shows the engine link, and a message in a trusted folder gets a reply.
5. With the hook wired, asking Claude Code to use a subagent puts a creature with a card on the map, and it goes back when the subagent ends.
6. `cmd-shift-g` shows the changes of a repository, and `cmd-l` shows and hides the terminal column.
