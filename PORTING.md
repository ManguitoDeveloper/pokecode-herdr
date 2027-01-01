# Porting PokeCode to Windows and Linux

A contributor guide. Nothing here is built or scheduled: it records what a port has to change, what is known, and what still has to be checked on real machines. macOS is the only supported system today (see [INSTALL.md](INSTALL.md)).

File references are against this repository (`mods/pokecode`, `mods/pokecode-tab`, `daemon/`, `hook/`). Search each file for the program or constant named in the row. The automated tests are not part of this copy.

## Status today

- PokeCode is macOS only. The mod, the engine and the hook call macOS tools and assume POSIX paths.
- Herdr itself is not macOS only. Its docs at [herdr.dev](https://herdr.dev) cover Windows 10 (1803 or newer, x64; ARM64 runs the x64 build under emulation) and Linux (x86_64 or ARM64) with a desktop session and a working Vulkan driver. Install commands: `irm https://releases.herdr.dev/app/install.ps1 | iex` on Windows, `curl -fsSL https://releases.herdr.dev/app/install.sh | sh` on Linux.
- Not a goal of a first port: WSL, Intel Macs (Herdr needs Apple Silicon), and the art tools under `mods/pokecode/tools/` (built art ships in the repo, so installing never needs them).

## What Herdr gives a mod, per OS

| Capability | What it is | Source |
| --- | --- | --- |
| Platform | `window().platform` is `"linux"`, `"macos"` or `"windows"`. `process.platform` and `os.platform()` also exist; on Windows it may read `"windows"` or `"win32"`, so normalise both. | `herdr.d.ts` in the Herdr app home; probe on a real machine |
| Files | `fs/promises` with `readFile`, `writeFile`, `readdir`, `exists`, `unlink`, `rmdir`, `mkdir`. No `stat`, `rename`, `realpath`. Writes are limited to the Herdr app home; reads work anywhere in the home folder. | `gpui-kit.d.ts`, Herdr's mod docs |
| Environment | No `process.env`. A mod cannot read environment variables. | `gpui-kit.d.ts` |
| Programs | `exec(command, args, { cwd, on, timeout })` runs a program directly with the user's real environment. Output comes back as a string, capped at 8 MiB, so binary output must go to a file. | `herdr.d.ts` |
| App home | `~/.config/herdr-app`, overridden by `HERDR_APP_HOME`. Always use `appHome()`, never a literal. | `herdr-app --help` |
| Keys | `cmd` in a keystroke means the platform modifier. Off macOS that is the Windows or Super key, which the OS keeps. Herdr's own Linux and Windows examples use `ctrl-shift-*`. On Windows `ctrl+alt` is AltGr. | Herdr's mod docs |
| Open URL | `cx.open_url` takes absolute `http(s)` URLs only. Opening a file or folder needs a program. | `gpui-kit.d.ts` |
| Clipboard | Text works on every OS. Image clipboard is not exposed to mods. | `gpui-kit.d.ts` |
| Fonts | `.ttf` and `.otf` files in a mod's `fonts/` load everywhere. Geist, Geist Mono and JetBrains Mono ship with Herdr. | Herdr's mod docs |
| Wayland | `window().visible` stays true while covered; PokeCode pauses on `window().active`, which is unaffected. | `herdr.d.ts` |

## Suggested design: one platform layer per side

Scattered `if (platform === "windows")` branches across about 60 files would triple the test surface and make "macOS unchanged" impossible to prove. Route every call through one layer instead.

- **Mod.** A `platform/` folder with a facade of one function per job (`stat`, `find`, `realpath`, `move`, `remove`, `mkdirPrivate`, `exists`, `head`, `tail`, `openPath`, `revealPath`, `openInEditor`, `trash`, `clipboardImageToFile`, `copyImageToClipboard`, `imageSize`, `imageConvert`, `thumbnail`, `reduceMotion`, `isEngineAlive`, `engineLaunchArgv`, `loginShell`, `python`, `which`, `bootTime`, `tempRoots`), backed by three tables: `macos.js` (today's argv moved byte for byte), `linux.js`, `windows.js`. Call sites stop naming programs. macOS parity then becomes one snapshot test per function.
- **Paths.** A `platform/paths.js` that is the only place paths are split or compared: separator-agnostic split and join, absolute detection for `C:\`, `C:/`, `\\?\` and UNC, case-insensitive compare on Windows. Confinement checks move onto it.
- **Windows helper.** PowerShell starts in 300 to 800 ms, too slow for stat and find polling. A dependency-free Node script (`hostkit.mjs`) does batched file operations in one process of about 50 ms (stat, find, list, exists, realpath, guard, mkdirp, move, remove, head, tail, touch). Use PowerShell only for rare, user-triggered jobs (clipboard image, recycle bin, boot time). Run hostkit on Linux CI too, as the reference the GNU table is compared against.
- **Linux.** Linux has `sh` and GNU coreutils, so its table is the macOS one with GNU flags (`stat -c`, `find -printf`) and XDG tools.
- **Engine.** One `daemon/src/platform.mjs` (shell, process-tree kill, image backend, clipboard, path checks, rename retry).
- **Hook.** `hook/pokecode.mjs` is a thin entry; shared logic goes in `hook/pokecode/core/`, harness specifics in `hook/pokecode/harnesses/`.
- **Images.** Off macOS, one Python helper using Pillow (size, convert with max edge and JPEG quality, thumbnail) serves the mod and the engine. Python and Pillow are already runtime dependencies of two helpers. The alternative is porting those helpers to Node with `sharp`: one runtime, but a native npm dependency and a larger rewrite.

## macOS-only spots and their replacements

Paths are relative to the repository root. Where a row names a path that starts with `app/`, `features/`, `shared/`, `assets/`, `tools/` or `tests/`, it is under `mods/pokecode/`.

| # | Where | macOS assumption | Linux replacement | Windows replacement |
| --- | --- | --- | --- | --- |
| 1 | `daemon/bin/start.sh`, `features/engine/controllers/link.js` | `/bin/zsh -lic` to get the login PATH for `node` | `$SHELL -lic` (read once with `sh -c 'printf %s "$SHELL"'`), `bash -lic` fallback | `node.exe` directly (PATH comes from the registry); `start.sh` unused |
| 2 | `features/engine/controllers/link.js` | `/bin/ps -o command= -p <pid>` for engine liveness | same (procps) | TCP connect to the port in `daemon.json` plus the engine's existing hello proof; no process listing |
| 3 | `daemon/src/state.mjs`, `features/engine/controllers/link.js` | inbox path hard-coded under `~/.config/herdr-app`; state under `~/.local/state` | `--inbox <path>` argument from the mod | same |
| 4 | `features/engine/controllers/link.js` and the home-expansion helper in `mods/pokecode` | `~/` expansion on `/` only | unchanged | accept `~\` and `~/`, join with the paths helper |
| 5 | `app/view/controllers/reduce-motion.js`, `features/bench/theme.js` | `/usr/bin/defaults read com.apple.universalaccess reduceMotion` | `gsettings get org.gnome.desktop.interface enable-animations` (`false` = reduced); KDE `kreadconfig6` or `kreadconfig5 --group KDE --key AnimationDurationFactor` (`0` = reduced) | `reg query "HKCU\Control Panel\Desktop\WindowMetrics" /v MinAnimate` (`0` = reduced) |
| 6 | `features/composer/composer.model.js`, `daemon/src/attach.mjs` | clipboard image through `osascript` JXA and `NSPasteboard` | Wayland: `wl-paste --list-types`, then `wl-paste --type image/png` redirected to a file. X11: `xclip -selection clipboard -t TARGETS -o`, then `-t image/png -o` to a file | `powershell.exe -NoProfile -STA -Command` with `[Windows.Forms.Clipboard]::GetImage().Save($args[0])`; the path is an argument, never interpolated |
| 7 | `mods/pokecode/tools/media/copy-image.jxa`, `features/bench/media.js` | copy an image to the clipboard through JXA | `wl-copy --type image/png < file` or `xclip -selection clipboard -t image/png -i file` | PowerShell (STA) `[Windows.Forms.Clipboard]::SetImage([Drawing.Image]::FromFile($args[0]))` |
| 8 | `features/bench/media.js`, `features/bench/galleryio.js`, `daemon/src/attach.mjs` | `sips` (size, convert, resize, JPEG quality) and `qlmanage` (thumbnails, SVG) | the Pillow helper for size, convert and thumbnail; SVG through `rsvg-convert` when installed, else a placeholder | the Pillow helper via `py -3`; SVG shows a placeholder; HEIC only with `pillow-heif` |
| 9 | `features/bench/media.js`, `features/bench/mdpanel.js`, `features/bench/refs.js`, `features/bench/benchmodel.js` | `/usr/bin/open`, `open -R` (reveal), `open -a <editor app>` | `xdg-open`; reveal through D-Bus `org.freedesktop.FileManager1.ShowItems` (`dbus-send`), fallback `xdg-open <folder>` | open: `cmd.exe /d /c start "" <path>` with the path as its own argument; reveal: `explorer.exe /select,<path>` (exit code 1 counts as success) |
| 10 | `features/bench/media.js` | `code -g` on PATH | same | `code.cmd` through `cmd.exe /d /c`, or the resolved `Code.exe` with `--goto` |
| 11 | `features/bench/git.js` | `/usr/bin/trash` | `gio trash`, fallback `trash-put` | PowerShell `Microsoft.VisualBasic.FileIO.FileSystem` `DeleteFile` or `DeleteDirectory` with `SendToRecycleBin` |
| 12 | `features/field/controllers/levels.js`, `features/bench/viewerkit.js`, `features/bench/guard.js`, plus `features/composer/components/attach/attach.js`, `features/chat/components/images/images.js`, `main.js`, `features/composer/components/voice/controllers/runner.js`, `features/terminal/controllers/screen-log.js`, `features/sidebar/utils/default-space.js`, `app/pokecode/pokecode.js`, `features/composer/components/slash/slash.js`, `features/bench/repos.js`, `features/bench/bench.js`, `features/bench/problems.js`, `features/bench/gallerymodel.js` | BSD tools at absolute paths: `stat -f` formats, `find -exec stat -f`, `/bin/test`, `/bin/realpath`, `/bin/mkdir -m`, `/bin/mv`, `/bin/rm`, `/usr/bin/head -c`, `/usr/bin/tail -c`, `/usr/bin/od`, `/usr/bin/touch`, `/bin/chmod` | GNU equivalents: `stat -c`, `find -printf '%T@\t%s\t%p\0'`; the rest at `/usr/bin` | the Windows helper's ops, one `node` call per batch; plain `fs/promises` where the mod API is enough |
| 13 | `features/bench/guard.js` | `xattr` resource-fork and OpenWith checks | skip | skip; add a reparse-point and junction check to the helper's guard |
| 14 | `app/view/utils/claude-sessions.js` | `ps eww` reads `HC_TERMINAL_ID` from Claude's environment; `HC_TERMINAL_SOCKET` path parse | same (procps) | a record the hook writes, see below |
| 15 | `features/sidebar/utils/default-space.js` | `/bin/ps -o pid=,lstart= -p $PPID` for the Herdr start time | same | the helper's `boot` op (PowerShell `Get-CimInstance Win32_Process` creation date of the parent) |
| 16 | `features/terminal/controllers/chips.js` | `sh -c 'test -f package.json && node --version'`; `core.attributesFile=/dev/null` | same | `fs.exists` plus `exec("node", ["--version"])`; `core.attributesFile=NUL` |
| 17 | `features/bench/fsutil.js` | folder listing through an `sh -c` script | same | the helper's `list` op |
| 18 | `features/bench/problems.js` | `/usr/bin/nice -n 10 node_modules/.bin/eslint` or `tsc` | same | `node` on the package's `bin` script (read from its `package.json`); no `nice` |
| 19 | `features/bench/containers.js` | docker at `/usr/local/bin`, `~/.orbstack/bin`, `/opt/homebrew/bin`; `open -a OrbStack` | `/usr/bin/docker` or PATH; hide the OrbStack button | `docker.exe` on PATH; hide the OrbStack button |
| 20 | `features/field/controllers/levels.js`, `features/chat/components/images/images.js`, `features/bench/editsave.js`, `features/bench/media.js` | `/usr/bin/python3` | `python3` on PATH; Pillow from the distro package | `py -3`, resolved once to an absolute `python.exe`; refuse the Microsoft Store stub (`WindowsApps\python.exe`) |
| 21 | `features/composer/components/voice/controllers/runner.js` | `/opt/homebrew/bin/ffmpeg` and `whisper-cli`, `-f avfoundation -i ":default"`, a POSIX recorder script with `stat -f %m` | PATH lookup; `-f pulse -i default` with `-f alsa -i default` fallback; same script with `stat -c %Y` | PATH lookup of `ffmpeg.exe` and `whisper-cli.exe`; a Node port of the recorder using `-f dshow -i audio="<device>"` |
| 22 | `features/chat/components/images/images.model.js` | `/tmp` to `/private/tmp` and `/var/folders` as trusted image roots | `/tmp/` plus the temp folder read once | `%TEMP%` read once through the helper |
| 23 | about 45 files in `mods/pokecode` (for example `features/sidebar/utils/default-space.js`, `features/bench/refs.js`, `features/bench/tree.js`, `features/chat/utils/display-text.js`, `features/composer/components/slash/slash.js`, `features/bench/guard.js`) | `split("/")`, `startsWith("/")` as the absolute check, `lastIndexOf("/")` | unchanged | the paths helper; `isSafePath` (`features/bench/refs.js`) must accept drive paths and still refuse control characters |
| 24 | 15 files in `mods/pokecode` (`shared/utils/hints.js`, `features/chat/components/ask-cards.js`, `features/chat/chat.js`, `app/components/dock/dock.model.js`, `features/field/components/scene/scene.js`, `features/sidebar/components/agents/agents.js`, `features/composer/components/popups/popups.js`, `features/bench/bench.js`, `features/bench/benchmodel.js`, `features/bench/editorpanel.js`, `features/bench/explorer.js`, `features/bench/ghmodel.js`, `features/bench/github.js`, `features/bench/graphpanel.js`, `features/bench/palette.js`) | `cmd-...` keystroke compares and the glyph hints | a `primary("enter")` helper giving `ctrl-enter`; hint text "Ctrl", "Alt", "Shift", "Enter" | same |
| 25 | `keys.json` | macOS chords | a generated Linux keys file | a generated Windows keys file |
| 26 | `layouts/pokecode.json`, `features/field/components/scene/scene.js`, `features/bench/theme.js` | `Helvetica Neue`, `SF Pro`, `SF Mono`, `Menlo`, `Monaco` | `ui_font: "Geist"`; stacks gain Geist, Geist Mono, JetBrains Mono, DejaVu Sans Mono | same with Segoe UI and Consolas |
| 27 | `daemon/src/bang.mjs` | `/bin/zsh -lc`; detached child and `process.kill(-pid)` for the group | `$SHELL -lc` | `pwsh -NoLogo -NoProfile -Command` (else `powershell.exe`); `taskkill /PID <pid> /T /F` |
| 28 | `daemon/src/lifecycle.mjs` | `SIGTERM`, `SIGINT`, `SIGHUP` handlers | same | add `SIGBREAK`; `SIGTERM` never arrives when Herdr stops the process, so the stale-`daemon.json` path has to cover it |
| 29 | `daemon/src/attach.mjs`, `daemon/src/session.mjs`, `daemon/src/trust.mjs` | `split("/")` for `..`, `startsWith("/")` for absolute | unchanged | `path.isAbsolute`; split on `/[\\/]/`. See known issues |
| 30 | `daemon/src/state.mjs` and the other modules that write secret files with `chmod 0700` or `0600` | POSIX modes | same | Node `chmod` only toggles read-only; rely on the home folder ACL and say so in INSTALL |
| 31 | `daemon/src/usage.mjs` | `spawn("nice", ...)` | same | spawn `node` directly |
| 32 | `daemon/src/state.mjs`, `hook/pokecode/core/files.mjs` (`writeJson`) | atomic `rename` over a live file | same | retry on `EPERM`, `EBUSY`, `EACCES` (for example 5 times, 20 ms apart) |
| 33 | `hook/pokecode/core/text.mjs` (`expandHome`), `core/phrases/words.mjs` (`leaks`), `core/files.mjs` (`ensurePrivateDirs`) | `~(?=\/)` expansion; narration filter `line.includes('/')`; `chmod` | unchanged | `~[\\/]`; filter on `\` too; the terminal record (row 14) is written by `core/terminal.mjs` |
| 34 | `hook/settings.hooks.json` | shell-form hook command with `$HOME` | exec form | exec form plus `SessionStart` |
| 35 | line endings | none declared | none | add `.gitattributes`: `* text=auto eol=lf`, and mark `*.png *.ttf *.webp *.gif *.bin *.mp3` as `binary` |

## Engine start, liveness, inbox and hook wiring per OS

| Piece | macOS (today) | Linux | Windows |
| --- | --- | --- | --- |
| Launch (mod runs `hc run --bg --name pokecoded --no-parent --no-notify --rm --cwd <daemonDir> --`) | `/bin/zsh -lic "exec node bin/pokecoded.mjs"` (`features/engine/controllers/link.js`) | `<loginShell> -lic "exec node bin/pokecoded.mjs --inbox <appHome>/mods/pokecode/.pokecode-inbox"` (a login shell, because `node` often comes from nvm or mise) | `<node.exe> bin/pokecoded.mjs --inbox <appHome>\mods\pokecode\.pokecode-inbox` |
| Liveness | `ps` output contains `pokecoded` | same | TCP connect to the `daemon.json` port plus the hello proof; Windows cannot show another process's command line without slow WMI, and the hello proof is stronger |
| Inbox path | hard-coded (`daemon/src/state.mjs`) | `--inbox` argument wins, then the `POKECODE_INBOX` environment variable, then the macOS default. The mod is the source of truth (`appHome()`) | same |
| Wire protocol, `daemon.json`, loopback TCP and WebSocket, files transport | unchanged | unchanged | unchanged. There are no unix sockets or named pipes anywhere. |
| Hook state | `~/.local/state/pokecode/{agents,pending}/` JSON files | same layout | same layout, plus `~/.local/state/pokecode/terminals/<HC_TERMINAL_ID>.json` with `{ "session", "pid", "cwd", "at" }`, written by the hook (which runs inside Claude with that variable set). It replaces `ps eww`. Treat it as a hint: map a terminal only to a session whose transcript exists and whose pid is alive. Prune after 12 hours like `agents/`. |

Hook wiring. macOS today uses the shell form (`hook/settings.hooks.json`). Claude Code runs the shell form through `sh -c` on macOS and Linux, through Git Bash on Windows, and through PowerShell when Git Bash is absent. The exec form spawns directly and works everywhere because `node` plus a script path needs no shell:

```json
{
  "type": "command",
  "command": "node",
  "args": ["/full/path/to/.local/share/pokecode/hook/pokecode.mjs"],
  "timeout": 5
}
```

Use the same entries as `hook/settings.hooks.json`, each in exec form. On Windows also add `SessionStart` if it is not there. On macOS the hook is installed once per user (see [INSTALL.md](INSTALL.md)), with `$HOME` in the command; a port needs that command in exec form with a full path.

`node` and `hc run -- node ...` resolve `node.exe` on PATH on Windows, but `.cmd` shims (`code`, `npm`, `pnpm`, `eslint`) do not resolve without `cmd /c`.

## Keys

- On Windows and Linux `cmd` means the Windows or Super key, which the OS keeps (Win+L locks the screen). Map every PokeCode `cmd-X` to `ctrl-shift-X`.
- `cmd-shift-X` becomes `ctrl-alt-shift-X` only where no AltGr clash exists, otherwise `alt-shift-X`. On Windows `ctrl+alt` is AltGr, so `ctrl-alt-*` can type characters on some keyboard layouts.
- Never map onto a terminal's own ctrl-letter (`ctrl-c`, `ctrl-d`, `ctrl-z`, ...).
- Inside mod panels there is no terminal, so `cmd-enter`, `cmd-c`, `cmd-a`, `cmd-s` can become `ctrl-...` directly.
- Mod code should compare `primary("c")` instead of `"cmd-c"`, and hints should render Ctrl, Alt, Shift and Enter instead of the macOS glyphs (row 24).
- Generate the per-OS keys files from `keys.json` with a reviewed mapping table instead of editing by hand, and review the table before shipping it.

## Data folders

Keep the same home-relative folders on all three systems: `~/.local/state/pokecode` and `~/.local/share/pokecode` (`%USERPROFILE%\.local\...` on Windows, which is where Claude Code itself keeps `.local\bin` and `.local\share\claude` there). One rule for mod, engine and hook, and no locator file needed. The mod config (`stateDir`, `daemonDir`) and the engine environment (`POKECODE_STATE`, `POKECODE_INBOX`) can already override them. The alternative (`%LOCALAPPDATA%` and the XDG variables) would need a locator file, because a mod cannot read environment variables.

Cache per machine, in the mod's preferences file: resolved `node`, `python`, `ffmpeg`, `whisper-cli`, login shell, Wayland flag, temp folder.

## Image, clipboard, open, trash and voice per OS

| Job | Linux | Windows |
| --- | --- | --- |
| Paste image | Probe `WAYLAND_DISPLAY` once (`sh -c 'printf %s "$WAYLAND_DISPLAY"'`, cached): `wl-paste` on Wayland, `xclip` on X11 | PowerShell `-NoProfile -STA`; STA is required for clipboard image APIs. Windows PowerShell 5.1 is always present |
| Copy image | `wl-copy` or `xclip` | PowerShell `SetImage` |
| Resize, convert, thumbnail | Pillow helper | Pillow helper through `py -3` |
| SVG thumbnail | `rsvg-convert` if present, else placeholder | placeholder |
| HEIC | Pillow with `pillow-heif` if installed | same |
| Open file or link | `xdg-open` | `cmd.exe /d /c start "" <path>` |
| Reveal | D-Bus `ShowItems`, fallback `xdg-open <folder>` | `explorer.exe /select,<path>` |
| Trash | `gio trash`, fallback `trash-put` | PowerShell recycle bin call |
| Reduce motion | `gsettings` or `kreadconfig` | `reg query` |
| Voice record | `ffmpeg -f pulse -i default` (PipeWire's pulse shim), fallback `-f alsa -i default` | `ffmpeg -f dshow -i audio="<device>"`. ffmpeg cannot record "the default mic" by name on Windows, so use the first DirectShow device and make it configurable (list with `ffmpeg -list_devices true -f dshow -i dummy`) |
| Voice transcribe | `whisper-cli` from a distro package or a source build | `whisper-cli.exe` from the whisper.cpp release zips |

Rules for every PowerShell or `cmd.exe` call: pass paths as separate arguments (`$args[0]`), never inside the `-Command` text, so `&`, `^`, `%`, quotes and spaces cannot inject commands. Exec output is text, so binary clipboard data always goes through a file.

Features that are fine to leave macOS-only in a first port: the "Start OrbStack" button, the macOS file-attributes check (`xattr`), HEIC images and SVG thumbnails on Windows (placeholder icon).

Other facts a port should handle: Python 3 and Pillow become an install requirement on Windows and Linux (seven runtime helpers are Python: `mods/pokecode/tools/files/save.py`, `tools/chat/chatscan.py`, `tools/field/levels.py`, `tools/media/pixelzoom.py`, `tools/radio/covers.py`, `tools/mermaid/render.py`, `tools/sprites/unpack.py`; two need Pillow). Git for Windows is needed for Claude Code's Bash tool; the `!command` chat shell uses PowerShell 7 or Windows PowerShell.

## Testing without the hardware

- **VMs on a Mac.** UTM (free): an Ubuntu 24.04 ARM64 desktop (GNOME, Wayland; repeat once on X11) and a Windows 11 ARM VM (Herdr's x64 build runs under emulation). Herdr on Linux needs a working Vulkan driver; in a VM that may mean Mesa's software renderer, which is slow but enough for a checklist. Parallels is a paid alternative, and a borrowed PC or laptop works too.
- **A probe step first.** Before writing the OS tables, confirm the inferred facts below with a throwaway mod that prints `window().platform`, `process.platform`, `os.platform()`, `home()`, `appHome()`, and runs `exec` on `node`, `code`, `py`, and `hc run -- node -e ...` to list `HC_*` variable names, plus a script that records the Claude project-folder encoding, the `~/.claude.json` key form, `%TEMP%` and the ffmpeg device list.

### Manual checklist, Linux (Ubuntu 24.04, GNOME Wayland, then once on X11)

1. Install, then `herdr-app check` is clean for the two mods.
2. Open the `pokecode` layout: the map draws, fonts are right, no missing-font boxes.
3. The engine starts by itself (the Sidebar shows the link up); "Restart chat engine" works.
4. New chat: send, stream, stop, resume from history.
5. Run `claude` in a terminal tab in a trusted folder and launch a subagent: its creature appears, walks, finishes, and the tab maps to its session.
6. Paste a screenshot into the composer (Wayland, then X11): it attaches and sends.
7. Workbench: open files, reveal in the file manager, open in VS Code, edit and save, discard to trash, changes diff, gallery thumbnails, copy image.
8. Problems panel lints a JS repo.
9. Containers panel lists Docker containers and logs.
10. Turn off animations in the desktop settings: PokeCode stops animating.
11. Voice: record, the level meter moves, a transcript arrives.
12. Every hint shows Ctrl, Alt and Shift, no macOS glyphs.

### Manual checklist, Windows (Windows 11)

Items 1 to 12 as Linux, with these differences: install from PowerShell; Explorer opens with the file selected; a Win+Shift+S screenshot pastes into the composer; discarded files land in the Recycle Bin; reduce motion is Settings, Accessibility, Visual effects, Animation effects off; voice uses the chosen microphone once the microphone privacy toggle is on. Then:

13. Chat `!dir` runs in PowerShell, and stop kills the whole command.
14. Close Herdr and reopen: the engine is found alive or restarted, with no duplicate engine.
15. A folder with spaces and non-ASCII letters (for example `C:\Users\José\Mis proyectos`) works in Files, chat attach and the hook.

### macOS parity

After any port work, run `herdr-app check` and a pass on a Mac: chat, terminal-tab mapping, paste image, workbench open, reveal, save and trash, voice, reduce motion, keys. Any change in the programs or arguments used on macOS blocks the change.

## Known issues to fix first

- **Path check that only splits on `/`.** `daemon/src/attach.mjs` (`hasDotDot`) checks for `..` by splitting the path on `/` only, and `daemon/src/session.mjs` and `daemon/src/trust.mjs` decide "absolute" with `startsWith("/")`. On Windows a path such as `C:\a\..\b` has no `/`, so the `..` goes unnoticed. Use `path.isAbsolute` and split on `/[\\/]/`. Related Windows forms to test: junctions, 8.3 short names, `C:foo`, UNC paths, case differences. The same applies to the mod's confinement checks (`features/bench/guard.js`, `isSafePath` in `features/bench/refs.js`). Have a security review cover all of them.
- **Line endings.** Add `.gitattributes` before anyone clones on Windows, or `.js` and `.json` files turn CRLF.
- **Python Store stub.** On Windows `python.exe` under `WindowsApps` opens the Store instead of running. Resolve Python explicitly and refuse that path.
- **Antivirus and path length.** The repository has about 9,400 files and folders, but the first start unpacks about 57,600 small pictures, so on Windows it can be slow and briefly lock files (the rename retry covers it; suggest a Defender exclusion for the mods folder). The longest path in the repository is under 100 characters, so with the Herdr app home it stays well under 260; long user names may need `LongPathsEnabled`. Checked: no Windows-illegal names, no case-only duplicates, no symlinks.

## Open questions, with defaults

| # | Question | Default |
| --- | --- | --- |
| 1 | Test machines | UTM VMs on a Mac; Parallels or a borrowed PC are options |
| 2 | Shell on Windows | Git for Windows required; the chat `!` shell uses PowerShell 7 or Windows PowerShell. Alternative: PowerShell only, where Claude Code falls back to its PowerShell tool |
| 3 | Python on Windows and Linux | Python 3 and Pillow as an install requirement. Alternative: port the helpers to Node with `sharp` |
| 4 | Where data lives | Same home-relative folders on every OS (see Data folders) |
| 5 | Shortcuts | `cmd-X` to `ctrl-shift-X` as in Keys; the generated table is reviewed before it ships |
| 6 | Hook scope | Once per user. This is what macOS does today. Alternative: per project, as the Antigravity hook does |
| 7 | Voice on Windows | First DirectShow audio device, configurable as `voice.device`. Alternative: no voice on Windows at first |
| 8 | WSL | Not supported. Herdr is a native Windows app; running the engine and Claude in WSL would mean cross-machine `exec`, `\\wsl.localhost` paths for the files transport, two home folders and hook state the Windows mod cannot see without path translation |
| 9 | Features that stay macOS-only | OrbStack button, `xattr` check, HEIC and SVG thumbnails on Windows |
| 10 | Creature packs | The first start runs `tools/sprites/unpack.py` with `/usr/bin/python3` (standard library only). A port needs its own path to Python, and a check of file locks and folder renames |

## Verified and inferred facts

Verified against local docs, binaries or the official web docs:

- Herdr runs on Windows, macOS and Linux, and `window().platform` reports which.
- The mod runtime exposes `process.platform`, `os.platform()`, `os.EOL`, `fs/promises` (the calls listed above), `net.connect`, `websocket`, `fetch`; no `process.env`, `stat`, `rename`, `realpath`.
- Mod writes are limited to the Herdr app home; reads work anywhere in the home folder.
- `exec` runs a program directly with the real environment and returns up to 8 MiB as text.
- `HERDR_APP_HOME` overrides the app home; the macOS binary also reads `XDG_CONFIG_HOME`.
- `cmd` in keystrokes is the platform modifier, so on Windows and Linux it is the Super or Windows key; `ctrl+alt` is AltGr on Windows.
- `cx.open_url` accepts absolute `http(s)` URLs only; text clipboard is portable; image clipboard is not exposed to mods.
- Fonts in a mod's `fonts/` load on every OS; `layouts/pokecode.json` names `Helvetica Neue`, a macOS font.
- Claude Code on Windows is native or WSL, keeps config in `%USERPROFILE%\.claude` and `%USERPROFILE%\.claude.json`, and installs `%USERPROFILE%\.local\bin\claude.exe`. Git for Windows is optional but needed for the Bash tool.
- Hooks: the shell form runs through `sh -c` on macOS and Linux, Git Bash on Windows, PowerShell without Git Bash; the exec form spawns directly, needs a real `.exe` on Windows, and `node` plus a script path works everywhere.
- The Agent SDK has Windows builds that bundle `claude.exe`. The engine already supports a custom Claude executable through the `claudePath` config (`daemon/src/session.mjs`).
- The engine transport is loopback TCP and WebSocket plus files.
- No Accessibility-permission prompt or microphone helper app exists in the code today.
- The facts under Known issues (file count, names, symlinks, path length).

Inferred, to confirm with the probe on real machines:

- The Windows app home is `%USERPROFILE%\.config\herdr-app`; on Linux it honours `$XDG_CONFIG_HOME/herdr-app`.
- `home()` returns `C:\Users\<name>` with backslashes on Windows. Rust file APIs accept `/` too, so mixed separators read and write fine, but string comparisons break.
- `process.platform` in the mod runtime reads `"windows"` or `"win32"`.
- `exec("node", ...)` finds `node.exe` on PATH; `.cmd` shims need `cmd /c`.
- herdr-core sets `HC_TERMINAL_ID` in terminal environments on Windows, but `HC_TERMINAL_SOCKET` is not a `/herdr-core/<id>/` path there (the parse at `app/view/utils/claude-sessions.js` would fail).
- Claude Code's project folder for `C:\Users\x\proj` is `C--Users-x-proj` (the same non-alphanumeric-to-`-` rule the engine's history code uses); `~/.claude.json` project keys on Windows may use either separator, so normalise before comparing.
- A rename over a file another process holds open succeeds on Windows when the reader opened it with delete sharing; antivirus or an indexer can still cause short `EPERM` or `EBUSY`, hence the retry.
- ffmpeg input names (`pulse`, `alsa`, `dshow`) and whisper.cpp packaging as listed in the voice row.
- PowerShell clipboard image APIs need STA.

## Sources

- Herdr: [herdr.dev](https://herdr.dev), install scripts `https://releases.herdr.dev/app/install.ps1` and `https://releases.herdr.dev/app/install.sh`
- Claude Code setup on Windows: https://code.claude.com/docs/en/setup
- Claude Code hooks (shell and exec form): https://code.claude.com/docs/en/hooks
- Herdr's own mod docs and type files in the Herdr app home (`AGENTS.md`, `herdr.d.ts`, `gpui-kit.d.ts`), and `herdr-app --help`
- A third-party article on installing Herdr on Linux (bitdoze) for the Vulkan requirement; it matches the herdr.dev docs
