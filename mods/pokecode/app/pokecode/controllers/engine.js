/** @import { PokeCode } from "../pokecode.js" */
import {
  readTextFile,
  shared,
  fonts,
  home,
  settings,
  playSound,
  writeTextFile,
  checking,
  appHome,
} from "herdr";
import * as fs from "fs/promises";
import { exec, watchFolder } from "../../../shared/lib/io/commands.js";
import { frameRects, signatureOf } from "../utils/props.js";
import { loadPokecode, pickFonts } from "../../../shared/theme/tokens.js";
import { parseModes } from "../utils/tab-layout.js";
import { bootMarker, parseAlive } from "../../../features/sidebar/utils/default-space.js";
import { readLook, LOOK_SHARED_KEY } from "../../../features/look/controllers/mode.js";
import { followLook } from "../../../features/look/utils/appearance.js";
import { parseUi } from "../pokecode.model.js";
import { createLink, herdrHost } from "../../../features/engine/controllers/link.js";
import { createUsageWatch } from "../../../features/usage/components/page.js";
import { createProgressFeed } from "../../../features/progress/controllers/feed.js";
import { createSoundWire } from "../../../features/sounds/controllers/wire.js";
import {
  createRadioWire,
  radioInert,
  radioMuted,
} from "../../../features/radio/controllers/wire.js";
import { Sidebar } from "../../../features/sidebar/sidebar.js";
import { Composer } from "../../../features/composer/composer.js";
import { MascotWalker } from "../../../shared/ui/mascot/components/walker.js";
import { Chat } from "../../../features/chat/chat.js";
import DragLayer from "../../components/drag/drag.view.js";
import { mascotClock } from "../../../shared/ui/mascot/controllers/clock.js";
import { parseObject } from "../../../features/bench/benchmodel.js";
import { readBenchText } from "../../../features/bench/benchsettings.js";
import { setTerminalLayout } from "../../../shared/store/terminal-layout.js";
import { IDLE_TICK_MS, SECOND_TICKS, TERMS_KEY, TICK_MS } from "../pokecode.constants.js";
import { makeWrite, makeRoute } from "./engine-link.js";
import { lookDeps } from "./look.js";
import { windowStates } from "./frame.js";
import { progressChanged } from "./progress.js";
import { radioChanged } from "./radio.js";
import { composerProps } from "./composer-link.js";
import { dragProps } from "./drag.js";
import { ensureBench } from "./bench.js";
import { runQueued } from "./commands.js";
import { watchLink, pending, tick } from "./tick.js";

/** @param {PokeCode} shell */
export async function start(shell, task) {
  const loaded = await loadPokecode(readTextFile, shell.base);
  if (loaded === null) return;
  shell.pokecode = loaded.pokecode;
  shell.write = makeWrite(shell, shell.pokecode.readOnlyHerdr === true);
  shell.route = makeRoute(shell, shell.pokecode.readOnlyHerdr === true);
  shell.shellRoute.setReadOnly(shell.pokecode.readOnlyHerdr === true);
  shell.modes = parseModes(shared(TERMS_KEY));
  shell.boot = await bootMarker(exec);
  shell.aliveText = await readTextFile(shell.alivePath);
  shell.alive = parseAlive(shell.aliveText);
  shell.refreshDock();
  const stored = await readLook(readTextFile, shell.base);
  shell.look = {
    ...stored,
    mixed: false,
    reduceMotion: loaded.chrome.reduceMotion === true || shell.game.reduced(),
    fonts: pickFonts(fonts()),
  };
  await followLook(shell.look.mode, lookDeps(shell));
  shell.roots = await loadRoots();
  shell.uiSaved = await readTextFile(shell.uiPath);
  shell.ui = parseUi(shell.uiSaved, { ...shell.ui, width: await legacyWidth(shell) });
  shell.windowCues.seed(windowStates(shell));
  shell.page = shell.ui.page;
  shell.lookSeq = shared(LOOK_SHARED_KEY)?.seq ?? 0;
  shell.link = createLink({ host: herdrHost(shell.cx, shell.WebSocket), config: shell.pokecode });
  shell.usageWatch = createUsageWatch((op, args) => shell.link.request(op, args));
  shell.progress = createProgressFeed({
    dir: `${home()}/.local/state/pokecode/progress`,
    watchFolder,
    readTextFile,
    readdir: (path) => fs.readdir(path),
    sleep: (ms) => shell.cx.sleep(ms),
    spawn: (run) => shell.cx.spawn(() => run()),
    onChange: (model) => progressChanged(shell, model),
  });
  shell.cx.spawn(() => shell.link.run());
  shell.sounds = createSoundWire({
    base: shell.base,
    dir: `${home()}/.local/state/pokecode/cues`,
    readOnly: shell.pokecode.readOnlyHerdr === true,
    settings,
    look: () => shell.look,
    readTextFile,
    readdir: (path) => fs.readdir(path),
    exec,
    watchFolder,
    playSound,
    now: () => Date.now(),
    timer: (run, ms) => shell.cx.timer.after(ms, run),
    sleep: (ms) => shell.cx.sleep(ms),
    spawn: (run) => shell.cx.spawn(() => run()),
  });
  shell.sounds.start();
  shell.radioWire = createRadioWire({
    exec,
    readTextFile,
    writeTextFile,
    now: () => Date.now(),
    spawn: (run) => shell.cx.spawn(() => run()),
    timer: (ms, run) => shell.cx.timer.after(ms, run),
    home: home(),
    base: shell.base,
    config: shell.pokecode.radio,
    silent: shell.pokecode.readOnlyHerdr === true,
    inert: radioInert({
      checking: checking(),
      readOnly: shell.pokecode.readOnlyHerdr,
      config: shell.pokecode.radio,
    }),
    launch: shell.boot,
    sounds: shell.sounds,
    random: Math.random,
  });
  shell.radioWire.radio.on(() => radioChanged(shell));
  shell.radioWire.sync({ muted: radioMuted(shell.look, settings()), working: 0 });
  shell.cx.spawn(() => shell.radioWire.init());
  const rects = frameRects(shell);
  const active = shell.active();
  shell.sent.sidebar = shell.sidebarProps(rects);
  shell.sidebar = task.new(Sidebar, shell.sent.sidebar);
  shell.composer = task.new(Composer, composerProps(shell, active));
  shell.walker = task.new(MascotWalker, {});
  shell.sent.chat = shell.chatProps(rects);
  shell.chat = task.new(Chat, shell.sent.chat);
  shell.dragLayer = task.new(DragLayer, dragProps(shell));
  mascotClock.attach("walk", () => shell.cx.notify(shell.walker));
  mascotClock.connect(shell.clock);
  if (shell.ui.bench.open) ensureBench(shell, null);
  shell.signature = signatureOf(shell, rects, active);
  shell.ready = true;
  runQueued(shell);
  watchLink(shell);
  shell.timers.every(
    {
      name: "shell.tick",
      ms: IDLE_TICK_MS,
      hidden: "slow",
      unfocusedMs: IDLE_TICK_MS,
      quickMs: TICK_MS,
      quick: () => pending(shell),
      quickUnfocused: true,
      refresh: () => {
        tick(shell, SECOND_TICKS);
        shell.cx.notify();
      },
    },
    (_cx, ms) => tick(shell, ms / TICK_MS)
  );
  task.notify();
}

async function loadRoots() {
  const settings = parseObject(await readBenchText(readTextFile, appHome()));
  setTerminalLayout(settings?.terminalLayout);
  const root = settings?.workspaceRoot;
  if (typeof root === "string" && root.startsWith("/")) return { explorer: root };
  return { explorer: null };
}

/** @param {PokeCode} shell */
async function legacyWidth(shell) {
  try {
    const saved = JSON.parse((await readTextFile(`${shell.base}/.chat.json`)) ?? "null");
    if (saved?.width > 0) return saved.width;
  } catch {
    return shell.ui.width;
  }
  return shell.ui.width;
}
