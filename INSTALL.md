# Install

This takes you from a Mac without PokeCode to a working PokeCode. Do the steps in order. Commands go in the Terminal app.

**Herdr's own "add layout" is not enough.** It copies only `layouts/` and `mods/`. The chat engine, the hook, the themes and the keys need the steps below.

- [1. What you need](#1-what-you-need)
- [2. Install](#2-install)
- [3. Start PokeCode](#3-start-pokecode)
- [4. Feed the creatures](#4-feed-the-creatures)
- [5. Antigravity (optional)](#5-antigravity-optional)
- [First choices](#first-choices)
- [Make it yours](#make-it-yours)
- [Update](#update)
- [Uninstall](#uninstall)
- [Troubleshooting](#troubleshooting)

PokeCode runs on macOS only. See [PORTING.md](PORTING.md) for Linux and Windows.

## 1. What you need

| Need | How to get it | How to check |
| --- | --- | --- |
| A Mac with Apple Silicon (Herdr's ready-made app needs it) | | `uname -m` prints `arm64` |
| Herdr (tested with 0.1.21) | `curl -fsSL https://releases.herdr.dev/app/install.sh \| sh` (see [herdr.dev](https://herdr.dev)) | `~/.local/bin/herdr-app --version` |
| Xcode Command Line Tools (gives `git` and `/usr/bin/python3`, which unpacks the creature pictures on first start) | `xcode-select --install` | `/usr/bin/python3 --version` |
| Node 24 or newer | `brew install node`, or `nvm install 24` | `/bin/zsh -lic 'node --version'` |
| pnpm (the package installer for the chat engine) | `brew install pnpm` | `pnpm --version` |
| Claude Code, signed in with your Claude subscription | [claude.com/claude-code](https://claude.com/claude-code) | `claude` opens and answers |

The `brew` commands need [Homebrew](https://brew.sh).

The chat engine does not use an API key. It only works with a Claude subscription sign-in.

The chat engine starts through a login shell. So the `node --version` check above must be done exactly as written, and must print v24 or newer.

Open Herdr once before you install. It creates its folder, `~/.config/herdr-app`. PokeCode needs that default folder: a custom `HERDR_APP_HOME` is not supported.

Optional programs, each for one feature:

| Feature | Needs |
| --- | --- |
| Antigravity tabs | Antigravity's `agy` command, signed in |
| Pull requests view | `gh`, signed in with `gh auth login` |
| Containers view | `docker` (Docker Desktop or OrbStack) |
| "Open in editor" in the Workbench | Visual Studio Code and its `code` command |
| Mermaid diagrams in the markdown viewer | Google Chrome |
| Sharp pictures when you zoom | Pillow for the system Python: `/usr/bin/python3 -m pip install --user Pillow` |
| Voice input | `brew install ffmpeg whisper-cpp` in `/opt/homebrew`, and the model file `ggml-large-v3-turbo-q5_0.bin` in `~/.local/share/pokecode/voice/models/` |

## 2. Install

### 2.1 Get the files

The download is about 130 to 180 MB and takes about 425 MB on disk, in about 9,400 files and folders. The creature pictures come as 970 packs, one file for each creature. It takes a while.

```sh
git clone --depth 1 https://github.com/ManguitoDeveloper/pokecode-herdr.git ~/pokecode-herdr
cd ~/pokecode-herdr
```

Run every command below from `~/pokecode-herdr`.

### 2.2 Check that nothing is in the way

```sh
ls -d ~/.config/herdr-app/mods/pokecode ~/.config/herdr-app/mods/pokecode-tab \
  ~/.config/herdr-app/layouts/pokecode.json ~/.config/herdr-app/themes/pokecode-light.json
```

On a first install every line says "No such file or directory". If one of them exists, it is an older PokeCode or something of yours with the same name. Move it aside first, or follow [Update](#update). Do not rename the two mod folders: PokeCode expects these names.

### 2.3 Copy the mods, layout and themes

```sh
mkdir -p ~/.config/herdr-app/mods ~/.config/herdr-app/layouts ~/.config/herdr-app/themes
rsync -a mods/pokecode mods/pokecode-tab ~/.config/herdr-app/mods/
rsync -a layouts/ ~/.config/herdr-app/layouts/
rsync -a --ignore-existing themes/ ~/.config/herdr-app/themes/
```

`--ignore-existing` keeps a theme of yours that has the same name, such as `tokyo-night-storm`.

### 2.4 Install the chat engine

This downloads its packages from the npm registry. They take about 400 MB.

```sh
mkdir -p ~/.local/share/pokecode/pokecoded
rsync -a daemon/ ~/.local/share/pokecode/pokecoded/
(cd ~/.local/share/pokecode/pokecoded && pnpm install --frozen-lockfile)
```

### 2.5 Add the keys

This makes a backup, then adds PokeCode's keys. It never replaces a key you already have: it prints the ones it kept. If you have not opened Herdr yet, it stops and changes nothing.

```sh
[ -f ~/.config/herdr-app/keys.json ] &&
  cp -n ~/.config/herdr-app/keys.json ~/.config/herdr-app/keys.json.before-pokecode
node - <<'EOF'
const fs = require("node:fs");
const file = `${process.env.HOME}/.config/herdr-app/keys.json`;
if (!fs.existsSync(file)) {
  console.log("Open Herdr once first, then run this again.");
  process.exit(1);
}
const mine = JSON.parse(fs.readFileSync(file, "utf8"));
const add = JSON.parse(fs.readFileSync("keys.json", "utf8"));
for (const [section, keys] of Object.entries(add)) {
  mine[section] ??= {};
  for (const [chord, command] of Object.entries(keys)) {
    if (!(chord in mine[section])) mine[section][chord] = command;
    else if (JSON.stringify(mine[section][chord]) !== JSON.stringify(command))
      console.log(`Kept your own key: ${section} ${chord}`);
  }
}
fs.writeFileSync(file, `${JSON.stringify(mine, null, 2)}\n`);
console.log("Keys added.");
EOF
```

You can also do it by hand: copy the entries of [keys.json](keys.json) into `~/.config/herdr-app/keys.json`. Herdr keeps an edited keys file as yours, so new Herdr default keys are not added to it later.

### 2.6 Optional extras

- **Example songs for the radio.** Eight free songs, about 21 MB ([authors and licences](songs/README.md)). This never replaces a song you already have:

  ```sh
  mkdir -p ~/.config/herdr-app/mods/pokecode/assets/music
  rsync -a --ignore-existing --exclude README.md songs/ ~/.config/herdr-app/mods/pokecode/assets/music/
  ```

- **Program icons.** [programs.json](programs.json) gives Claude and Antigravity their PokeCode icons. If `~/.config/herdr-app/programs.json` does not exist, run `cp -n programs.json ~/.config/herdr-app/programs.json`. If it exists, add the two entries inside its `programs` group by hand.
- **Readable terminal text.** Add `"minimum_contrast": 4.5` to `~/.config/herdr-app/settings.json`.

### 2.7 Check the mods

```sh
~/.local/bin/herdr-app check ~/.config/herdr-app/mods/pokecode
~/.local/bin/herdr-app check ~/.config/herdr-app/mods/pokecode-tab
```

Each must finish without an error.

## 3. Start PokeCode

1. Quit Herdr and open it again.
2. Press `cmd-shift-l` until PokeCode shows. It goes to the next layout each time.
3. You see the field map. `cmd-j` opens and closes the chat.

The chat engine starts on its own the first time it is needed.

**The first start takes a little longer.** PokeCode unpacks the creature pictures once. It runs `/usr/bin/python3` for this, so Step 1 needs the Command Line Tools.

1. The map shows at once. A notice says the creatures are getting ready.
2. Wait. It took 9 to 18 seconds on the Mac we tested. Creatures appear when it is done.
3. Keep Herdr open if you can. If you close it early, the next start finishes the job.

The unpacked pictures go to `~/.config/herdr-app/mods/pokecode/.cache/sprites/`, about 240 MB. The packs stay in `assets/sprites/packs/`, about 145 MB. Both are kept, so the creatures take about 385 MB on disk.

A chat starts only in a folder that Claude Code trusts. If a chat says the folder is not trusted, run `claude` there once and accept the question.

## 4. Feed the creatures

A creature appears when Claude Code, running in a Herdr tab or a PokeCode chat, starts a subagent. For that, something must tell PokeCode about it. There are two ways. **Use only one of them.** Both write the same files.

### Way A: the PokeCode hook (for most people)

A hook is a script that Claude Code runs when something happens. You install it once, for all your projects.

1. Copy the hook:

   ```sh
   mkdir -p ~/.local/share/pokecode/hook
   rsync -a hook/ ~/.local/share/pokecode/hook/
   ```

2. Add it to your Claude Code settings. This makes a backup, keeps your own hooks and replaces older PokeCode entries, so you can run it again after an update. It changes nothing if a PokeCode hook from somewhere else is already in that file:

   ```sh
   mkdir -p ~/.claude
   [ -f ~/.claude/settings.json ] && cp -n ~/.claude/settings.json ~/.claude/settings.json.before-pokecode
   node - <<'EOF'
   const fs = require("node:fs");
   const file = `${process.env.HOME}/.claude/settings.json`;
   const mine = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
   const ours = (hook) => String(hook.command).includes("share/pokecode/hook/pokecode.mjs");
   mine.hooks ??= {};
   for (const [event, groups] of Object.entries(mine.hooks)) {
     const left = groups
       .map((group) => ({ ...group, hooks: (group.hooks ?? []).filter((hook) => !ours(hook)) }))
       .filter((group) => group.hooks.length > 0);
     if (left.length > 0) mine.hooks[event] = left;
     else delete mine.hooks[event];
   }
   if (JSON.stringify(mine.hooks).includes("pokecode.mjs")) {
     console.log("Another PokeCode hook is already wired. Nothing changed.");
     process.exit(0);
   }
   const add = JSON.parse(fs.readFileSync("hook/settings.hooks.json", "utf8")).hooks;
   for (const [event, groups] of Object.entries(add))
     mine.hooks[event] = [...(mine.hooks[event] ?? []), ...groups];
   fs.writeFileSync(file, `${JSON.stringify(mine, null, 2)}\n`);
   console.log("Hook added.");
   EOF
   ```

3. Start a new Claude Code session.

If a project already has its own PokeCode hook in `.claude/settings.json` or `.claude/settings.local.json`, remove those entries. Otherwise every event is recorded twice.

The Progress hook (`pokecode.mjs`) never allows or denies a tool. The question hook below passes on the answer you give in the chat. It never answers by itself. The Progress hook writes short records into `~/.local/state/pokecode`. In a Herdr terminal it also adds one line to each prompt you send to Claude Code, `PokeCode Progress view: shown` or `hidden`, so Claude knows whether the Progress page is open. To switch it off somewhere, set `POKECODE_SKIP=1` in that environment.

**What the Progress page shows.** The hook keeps one record per chat for 7 days, in `~/.local/state/pokecode/progress`: which plan or checklist the chat works on, its task list, the last `Next:` line and times. To find the plan, it reads the paths of the files Claude opens or writes, and the text of its terminal commands. It never stores your prompts, Claude's replies or the command texts. A chat with no plan, checklist or task list says so, and you can pick a recent plan there.

**Protect the hook (recommended).** An assistant that may edit your files could also change the hook, which then runs as you. To make that harder for Claude Code, add these rules to `permissions.deny` in `~/.claude/settings.json`:

```json
"Edit(~/.local/share/pokecode/hook/**)", "Edit(~/.claude/settings*.json)"
```

**Questions in the chat (optional, recommended).** The question hook (`pokecode-ask.mjs`, copied in step 1) passes to the chat Claude's questions, its plans, and only those permission requests it would have asked you in the terminal anyway. Without it, Claude's questions stay in the terminal. It works only in a Herdr terminal and only while PokeCode's chat engine runs.

- It talks only to the chat engine on this Mac. For each waiting Claude session it writes one empty marker file in the state folder, and removes it when the hook ends. It writes nothing else.
- A question waits up to 9 minutes 30 seconds. If Herdr is not in front for 60 seconds, the chat panel is closed, the engine is off, or you press "Show terminal" on that tab, the question goes back to the terminal. Without an answer, the terminal asks as usual.
- For a session in a terminal, the chat has no "Allow for this project". It offers "Allow once" and "Deny".
- **The risk that remains:** a program under the same Mac account can read the chat engine's key and answer in your place. Put commands you never want run under a deny rule.

To add it, from the PokeCode download, check the entries first, then write them into your settings:

```sh
node scripts/harness/ask-settings.mjs show
node scripts/harness/ask-settings.mjs add ~/.claude/settings.json
```

`add` keeps a backup at `~/.claude/settings.json.before-pokecode-ask`. `add` refuses a hooks folder that is inside a project's `.claude` folder or a git work tree. To use it anyway, add `--allow-project-dir`. Use `--hooks-dir <folder>` to keep the hook somewhere other than `~/.local/share/pokecode/hook`.

### Way B: the plugin (only for manguito-code-agency workspaces)

If your workspace uses [manguito-code-agency](https://github.com/manguito-code-agency/manguito-code-agency), use its plugin [mca-plugin-pokecode](https://github.com/manguito-code-agency/mca-plugin-pokecode) instead:

```sh
mca plugin add pokecode
```

The plugin's README explains how to run `mca`. The plugin stays silent when a script named `pokecode.mjs` is wired, so do not follow Way A as well.

## 5. Antigravity (optional)

Antigravity chats show in PokeCode's window without any extra step. To also see Antigravity's helpers as creatures, add the hook to **each project** where you use it. Its command uses a path inside the project, so it cannot be installed once. Skip this if the project uses the plugin (Way B).

`<project>` is the folder of your project.

1. Copy the hook files into the project:

   ```sh
   mkdir -p "<project>/.claude/hooks/pokecode" "<project>/.agents"
   rsync -a hook/pokecode/ "<project>/.claude/hooks/pokecode/"
   rsync -a hook/pokecode.mjs hook/pokecode-cues.mjs "<project>/.claude/hooks/"
   ```

2. Open [hook/pokecode/harnesses/antigravity.hooks.json](hook/pokecode/harnesses/antigravity.hooks.json).
3. If `<project>/.agents/hooks.json` does not exist, copy the file there: `cp -n hook/pokecode/harnesses/antigravity.hooks.json "<project>/.agents/hooks.json"`.
4. If it exists, back it up, then add the whole `"pokecode": { ... }` entry as one more top-level key. Keep every other entry as it is.

Do not wire these project copies into a Claude Code settings file. Way A already covers Claude Code.

The hook never answers Antigravity's permission questions. In its Auto mode, Antigravity approves edits and safe commands by itself, with or without the hook.

## First choices

PokeCode starts in dark mode, Glass style, with sound off. Open the menu with `cmd-shift-m`:

- **Team**: the creature for each kind of agent.
- **Map**, **Trainer** and **Camp**: what you see on the field.
- **Mode** and **Style**: light or dark; Glass, Solid or Game UI. The screenshots use Game UI.
- **Frames** (Game UI only) and **Paper** (the markdown reader).
- **Sound**: game sounds on or off.
- **Default space**: the folder PokeCode opens with.

**Problems list.** Opening a code file in the Workbench starts that project's own `eslint` by itself on its changed files, so open only projects you trust, or list them in `readOnlyRepos` below. `tsc` runs only when you press a key.

**Radio.** The example songs from step 2.6 are the only ones included. Put your own MP3 files in `~/.config/herdr-app/mods/pokecode/assets/music` (create it if it is not there) and press "Refresh songs" on the radio page.

## Make it yours

The Workbench (files and changes) shows the folder of the open space. To show a whole projects folder, create `~/.config/herdr-app/mods/pokecode/.pokecode-bench.json`:

```json
{
  "workspaceRoot": "/full/path/to/your/code",
  "readOnlyRepos": ["a-repo-you-only-read"],
  "extraRepos": ["/full/path/to/another/side-project"]
}
```

- `workspaceRoot` is the full path of your projects folder. Do not write `~`.
- `readOnlyRepos` are repos the Workbench must never save to or commit in: a folder name inside `workspaceRoot`, or a full path. A folder name needs `workspaceRoot`.
- `extraRepos` adds repos from outside `workspaceRoot`.
- `terminalLayout` is the Herdr layout the "Open in ..." button switches to when a chat has moved to a terminal. It ships as `terminals`, one of Herdr's own. Write the name of another layout of yours to use it.

What you write there wins over `bench.json`. Updates keep your file. Restart Herdr after a change.

Some mistakes turn saving, staging, discarding and committing off until you fix them, so that they cannot quietly remove your read-only protection. That happens when:

- the file is not valid JSON or cannot be read (for example, a link to a file that was moved);
- it has a setting that is not in `bench.json`, also inside a group such as `scm` (check the spelling and the place). The names inside `repoSpecies` are yours;
- `workspaceRoot` is not a full path, or names a folder that does not exist or cannot be checked;
- `readOnlyRepos` is not a list of names, has an entry that starts with `~`, has a folder name while `workspaceRoot` is empty, or names a folder that does not exist or cannot be checked.

Source Control shows the reason at the bottom, and saving a file repeats it. If a folder was only away (an external disk), connect it and press the refresh button in Source Control. An `extraRepos` folder that does not exist turns nothing off. PokeCode cannot tell when you name the wrong folder that does exist, so check that your read-only repos refuse a save.

## Update

```sh
cd ~/pokecode-herdr
git pull
```

Then, from `~/pokecode-herdr`:

1. Repeat steps [2.3](#23-copy-the-mods-layout-and-themes) and [2.4](#24-install-the-chat-engine).
2. Copy the light theme again, because step 2.3 keeps the old one: `rsync -a themes/pokecode-light.json ~/.config/herdr-app/themes/`
3. Repeat step [2.5](#25-add-the-keys). It adds new keys and keeps the ones you have.
4. If you use Way A, repeat its steps 1 and 2. For Antigravity, repeat its copy commands in each project.
5. Restart Herdr, then choose "Restart chat engine" in the sidebar. Restarting Herdr alone does not stop the old engine.

PokeCode can reload by itself a few seconds after step 1. If the creature pictures changed, it unpacks the new ones, which takes a few seconds to a minute.

The copy replaces PokeCode's own files, including any you edited by hand (`config.json`, `pokecode.json`, `bench.json`, the layout). Files that a newer version removed stay behind. Your choices from the menu, `.pokecode-bench.json` and your songs stay.

If `git pull` fails because the history changed, delete `~/pokecode-herdr` and get the files again (step 2.1).

### Remove the old loose pictures

The copy keeps the old creature folders from the previous version. They take about 240 MB and are not used once the packs are there. To clear them:

1. Quit Herdr.
2. Run this. It moves the old creature folders, and nothing else, to a new `old-creatures` folder on your home folder. It does nothing if the packs are not installed:

   ```sh
   test -f ~/.config/herdr-app/mods/pokecode/assets/sprites/packs/version.json && mkdir ~/old-creatures && find ~/.config/herdr-app/mods/pokecode/assets/sprites -mindepth 1 -maxdepth 1 -type d -name '[0-9][0-9][0-9][0-9]' -exec mv {} ~/old-creatures/ \;
   ```

3. Open Herdr again and check that the creatures show.
4. In Finder, choose Go > Home and drag `old-creatures` to the Trash.

This is optional. The old folders only take space. If the command says `File exists`, an `old-creatures` folder is already there: move it to the Trash and run the command again.

## Uninstall

Do these from `~/pokecode-herdr`, in order.

1. In Herdr, press `cmd-shift-l` until another layout shows.
2. Quit Herdr. Then stop the chat engine, which can keep running:

   ```sh
   pkill -f "bin/pokecoded.mjs"
   ```

3. Remove the question hook first, from the PokeCode download. It keeps your other entries and prints the backup it leaves, if it made one:

   ```sh
   node scripts/harness/ask-settings.mjs remove ~/.claude/settings.json
   ```

   Then remove the Progress hook entries from your Claude Code settings:

   ```sh
   node - <<'EOF'
   const fs = require("node:fs");
   const file = `${process.env.HOME}/.claude/settings.json`;
   if (!fs.existsSync(file)) process.exit(0);
   const mine = JSON.parse(fs.readFileSync(file, "utf8"));
   const ours = (hook) => String(hook.command).includes("share/pokecode/hook/pokecode.mjs");
   for (const [event, groups] of Object.entries(mine.hooks ?? {})) {
     const left = groups
       .map((group) => ({ ...group, hooks: (group.hooks ?? []).filter((hook) => !ours(hook)) }))
       .filter((group) => group.hooks.length > 0);
     if (left.length > 0) mine.hooks[event] = left;
     else delete mine.hooks[event];
   }
   fs.writeFileSync(file, `${JSON.stringify(mine, null, 2)}\n`);
   console.log("Hook removed.");
   EOF
   ```

   If you added the two "protect the hook" rules, remove them too. If you use the plugin, run `mca plugin remove pokecode` instead.

4. Remove PokeCode's keys (only the ones that still have PokeCode's command):

   ```sh
   node - <<'EOF'
   const fs = require("node:fs");
   const file = `${process.env.HOME}/.config/herdr-app/keys.json`;
   const mine = JSON.parse(fs.readFileSync(file, "utf8"));
   const added = JSON.parse(fs.readFileSync("keys.json", "utf8"));
   for (const [section, keys] of Object.entries(added)) {
     for (const [chord, command] of Object.entries(keys))
       if (JSON.stringify(mine[section]?.[chord]) === JSON.stringify(command)) delete mine[section][chord];
     if (section !== "global" && Object.keys(mine[section] ?? {}).length === 0) delete mine[section];
   }
   fs.writeFileSync(file, `${JSON.stringify(mine, null, 2)}\n`);
   console.log("Keys removed.");
   EOF
   ```

5. **Save your own things first** if you want them: your songs in `~/.config/herdr-app/mods/pokecode/assets/music` and `.pokecode-bench.json`. The next command deletes them.

   ```sh
   rm -rf ~/.config/herdr-app/mods/pokecode ~/.config/herdr-app/mods/pokecode-tab
   rm -f ~/.config/herdr-app/layouts/pokecode.json ~/.config/herdr-app/layouts/pokecode.svg
   rm -f ~/.config/herdr-app/themes/pokecode-light.json
   rm -rf ~/.local/share/pokecode
   ```

6. `~/.local/state/pokecode` holds your personal state: chat engine settings, agent records, logs. Delete it (`rm -rf ~/.local/state/pokecode`) or keep it.
7. If you used them: remove the `claude` and `antigravity` entries you added to `programs.json`, and `minimum_contrast` from `settings.json`.
8. `themes/tokyo-night-storm.json` stays, in case you use it elsewhere.
9. In each project where you set up Antigravity: remove the `pokecode` entry from `.agents/hooks.json` first, then delete `.claude/hooks/pokecode.mjs`, `.claude/hooks/pokecode-cues.mjs` and `.claude/hooks/pokecode/`.
10. Delete the download: `rm -rf ~/pokecode-herdr`.

Some things stay. Remove them if you want:

- pnpm's package store, about 400 MB: `pnpm store prune`.
- In Antigravity projects: an empty `.claude/hooks` folder, and `{}` in `.agents/hooks.json`.
- Chat transcripts. They belong to Claude Code.
- `~/Library/Application Support/gpui-shell/apps/pokecode-*`.
- The `*.before-pokecode` and `*.before-pokecode-ask` backups. Delete them when you are sure you do not need them.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| A mod does not load | Run `herdr-app check` on it (step 2.7). It prints what is wrong. |
| A key does nothing | PokeCode's keys are in [keys.json](keys.json) (`herdr-app commands` lists only Herdr's own commands). Check the key is in `~/.config/herdr-app/keys.json`. Step 2.5 keeps your own key when it is already taken. |
| The card says "Chat is not answering", or the sidebar says "link: down" | Choose "Restart chat engine" on the card or in the sidebar. The sidebar asks you to press it again. If it stays, run `/bin/zsh -lic 'node --version'`: it must print v24 or newer. Then try the engine by hand: `cd ~/.local/share/pokecode/pokecoded && node bin/pokecoded.mjs`. It prints why it fails. Press `ctrl-c` to stop it. |
| The chat says "Not logged in · Please run /login" | Run `claude` in a terminal and sign in, then choose "Restart chat engine" in the sidebar. |
| The chat is stuck | In the sidebar, choose "Restart chat engine". |
| The card says "Folder not trusted" | Choose "Open terminal to trust" on the card. It opens a terminal tab that runs `claude` in that folder, where you accept Claude's trust question, then send again. You can also run `claude` in that folder yourself once. |
| A question stays in the terminal | The question goes back to the terminal when the chat panel is closed, the engine is off, "Show terminal" is on for that tab, Herdr has not been in front for 60 seconds, or 9 minutes 30 seconds have passed. Check that the chat panel is open, the engine is running (sidebar), "Show chat" is pressed, and `POKECODE_SKIP` is not `1`. To compare your settings with the entries it needs, run `node scripts/harness/ask-settings.mjs show` from the PokeCode download. |
| The card says "This chat is running in another program" | The session is open in a program that is not PokeCode. Close it there, then choose "Try again". PokeCode does not start a second copy. |
| The card says "This chat is running in another tab" | Choose "Go to it" to open that tab. |
| The card says "Too many chats are working" | Eight chats are live at once by default. An install from before this version keeps 3 until you change `pool` in `~/.local/state/pokecode/pokecode/config.json` and restart the chat engine. Stop one that is working or waiting for you, or wait for one to finish, then choose "Try again". |
| The card says "The chat engine restarted and this answer was lost." | Choose "Put my message in the message box", then press Enter to send it. If the card says "The chat engine restarted before your message reached Claude. Send it again.", send it again. |
| An old engine still runs after an update | An engine from before the update keeps running until it is restarted. Choose "Restart chat engine" in the sidebar. Restarting Herdr alone does not stop it. |
| You need the engine's own record of a failure | `~/.local/state/pokecode/logs/engine.log` has one line per event: time, action, error code, chat state and a short chat id. It never holds message text, answers or folder names. The older copy is `engine.log.1`. |
| The card says "Not using your subscription" | Remove the API key setting, then choose "Sign in". PokeCode only uses a Claude subscription. |
| No creatures appear | Way A: check `~/.claude/settings.json` has the entries, `~/.local/share/pokecode/hook/pokecode.mjs` exists and `POKECODE_SKIP` is not `1`. Start a new session. Files should appear in `~/.local/state/pokecode/agents` while a subagent runs. |
| The Progress page says "May be out of date" | Send that chat a message. If it stays, the hook is missing or old: do steps 1 and 2 of Way A again (for Antigravity, its own section), then start a new chat. |
| The "Open in ..." button does nothing | `terminalLayout` names a layout you do not have. Remove it from `.pokecode-bench.json` or write a name from `~/.config/herdr-app/layouts`, then restart Herdr. |
| Saving files or zooming fails | Run `xcode-select --install`. For zoom, also install Pillow (see step 1). |
| The Workbench will not save or commit | Read the reason at the bottom of Source Control. `.pokecode-bench.json` must be valid JSON with known settings only, each in its place. `workspaceRoot` must be a full path to a folder that exists, and `readOnlyRepos` a list of folders that exist. |
| A change to `.pokecode-bench.json` does nothing | Restart Herdr. Saving a hidden file does not reload the mod. |
| The pull requests view shows an error card | It names the cause, most often `gh auth login`. |
| The Containers view is empty | Start Docker or OrbStack. `docker ps -a` must work. |
| Voice input does nothing | Check the three voice items in step 1. |
| Creatures are blank, and a notice says "Getting your creatures ready" | Wait up to a minute. Keep Herdr open. Blank creatures are normal until the first start ends. |
| A notice says "There is not enough disk space for the creatures" | Free at least 500 MB, then open Herdr again. |
| A notice says "PokeCode cannot save files in its own folder" | Check that you can write to `~/.config/herdr-app/mods/pokecode` (`ls -ld` shows the owner). Then open Herdr again. |
| A notice says "could not get your creatures ready" | Run `xcode-select --install` in Terminal, then open Herdr again. |
| A notice says the creature pictures are "missing or damaged" or "incomplete" | Open Herdr again. PokeCode repairs them one at a time. A repaired picture can stay blank until you open Herdr once more. If the notice stays, repeat step 2.3. |
| One creature picture stays wrong, with no notice | Quit Herdr, run `rm -rf ~/.config/herdr-app/mods/pokecode/.cache/sprites` and open Herdr again. PokeCode makes the pictures again in about 15 seconds. |
| A notice says "more than 10 minutes" | Open Herdr again. The unpacking continues where it stopped. |
| A notice says "Another window" is getting the creatures ready | Wait a few minutes, then open this window again. |
