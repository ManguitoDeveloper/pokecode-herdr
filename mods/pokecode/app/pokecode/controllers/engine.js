/** @import { PokeCode } from "../pokecode.js" */
import {
  readTextFile,
  shared,
  setShared,
  fonts,
  home,
  settings,
  playSound,
  writeTextFile,
  checking,
} from "herdr";
import * as fs from "fs/promises";
import { exec, watchFolder } from "../../../shared/lib/io/commands.js";
import { frameRects, signatureOf } from "../utils/props.js";
import { pickFonts } from "../../../shared/theme/tokens.js";
import { LOOK_SHARED_KEY } from "../../../features/look/controllers/mode.js";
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
import { IDLE_TICK_MS, SECOND_TICKS, TERMS_KEY, TICK_MS } from "../pokecode.constants.js";
import { makeWrite, makeRoute } from "./engine-link.js";
import { readStart } from "./engine-reads.js";
import { takeReads } from "./late-start.js";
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
  const reads = await readStart(shell);
  if (reads === null || shell.closed) return false;
  shell.building = true;
  shell.pokecode = reads.pokecode;
  shell.write = makeWrite(shell, shell.pokecode.readOnlyHerdr === true);
  shell.route = makeRoute(shell, shell.pokecode.readOnlyHerdr === true);
  shell.shellRoute.setReadOnly(shell.pokecode.readOnlyHerdr === true);
  forgetStoredTerminals(shell);
  shell.refreshDock();
  takeReads(shell, reads, {
    mixed: false,
    reduceMotion: reads.chrome.reduceMotion === true || shell.game.reduced(),
    fonts: pickFonts(fonts()),
  });
  shell.windowCues.seed(windowStates(shell));
  shell.lookSeq = shared(LOOK_SHARED_KEY)?.seq ?? 0;
  shell.link = createLink({ host: herdrHost(shell.cx, shell.WebSocket), config: shell.pokecode });
  shell.usageWatch = createUsageWatch((op, args) => shell.link.request(op, args));
  shell.progress = createProgressFeed({
    dir: `${home()}/.local/state/pokecode/progress`,
    picksPath: `${shell.base}/.pokecode-progress.json`,
    watchFolder,
    readTextFile,
    writeTextFile,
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
    launch: shell.boot ?? null,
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
  return true;
}

/** @param {PokeCode} shell */
function forgetStoredTerminals(shell) {
  if (shell.pokecode.readOnlyHerdr === true || shared(TERMS_KEY) === null) return;
  setShared(TERMS_KEY, null);
}
