/** @import { PokeCode } from "../pokecode.js" */
import { frameRects } from "../utils/props.js";
import { bump } from "../../../shared/lib/io/stats.js";
import { MOTION } from "../../../shared/theme/tokens.js";
import {
  sidebarWithBlur,
  chatParked,
  chatWithScene,
  benchParked,
  benchWithScene,
  EMPTY_SCENE,
  sceneKey,
  sceneFonts as modelSceneFonts,
} from "../pokecode.model.js";
import { glassPolicy, transitionPolicy } from "../../../shared/ui/glass.js";
import { SWAP_CAP_MS } from "../pokecode.constants.js";
import { publishDock } from "./dock.js";
import { touch } from "./frame.js";
import { shownLook } from "./look.js";

/** @param {PokeCode} shell */
function stillQueued(shell, due) {
  return due !== null && shell.clock.overdue(due) === 0;
}

/** @param {PokeCode} shell */
export function queueGlass(shell) {
  if (!shell.ready || stillQueued(shell, shell.glassDue)) return;
  shell.glassDue = shell.clock.now();
  shell.cx.timer.after(MOTION.glassSyncMs, () => {
    shell.glassDue = null;
    syncGlass(shell);
  });
}

/** @param {PokeCode} shell */
export function queueDock(shell) {
  if (!shell.ready || stillQueued(shell, shell.dockDue)) return;
  shell.dockDue = shell.clock.now();
  shell.cx.timer.after(MOTION.glassSyncMs, () => {
    shell.dockDue = null;
    publishDock(shell);
  });
}

/** @param {PokeCode} shell */
export function syncGlass(shell) {
  const rects = frameRects(shell);
  if (!shell.ready || rects === null) return;
  publishDock(shell);
  shell.sent.sidebar = sidebarWithBlur(shell.sent.sidebar, rects.sidebar, shell.scene);
  shell.sidebar.set_props(shell.sent.sidebar);
  bump("glass.fanout");
  syncBenchGlass(shell);
  const parked = chatParked(shell.ui, shell.moved);
  if (parked && shell.sent.chat.parked === true) return;
  shell.sent.chat = chatWithScene(
    shell.sent.chat,
    shell.scene,
    glassInner(shell),
    parked,
    shell.owner
  );
  shell.chat.set_props(shell.sent.chat);
  bump("glass.fanout");
}

/** @param {PokeCode} shell */
function syncBenchGlass(shell) {
  if (shell.bench === null) return;
  const parked = benchParked(shell.ui, shell.moved);
  if (parked && shell.sent.bench.parked === true) return;
  shell.sent.bench = benchWithScene(shell.sent.bench, shell.scene, glassInner(shell), parked);
  shell.bench.set_props(shell.sent.bench);
  bump("glass.fanout");
}

/** @param {PokeCode} shell */
export function glassInner(shell) {
  return glassPolicy(shell.moved, drawerPolicy(shell), shell.scene.policy);
}

/** @param {PokeCode} shell */
export function wantsBlur(shell) {
  return shell.look?.style === "glass";
}

/** @param {PokeCode} shell */
export function holdSwap(shell, ms) {
  shell.swapping = true;
  shell.swapTask?.cancel();
  shell.swapTask = shell.cx.timer.after(ms, () => {
    shell.swapTask = null;
    shell.swapping = false;
    touch(shell);
  });
}

/** @param {PokeCode} shell */
export function beginSwap(shell) {
  if (!shell.ui.open || shell.page !== "chat" || !shell.dock.present) return;
  holdSwap(shell, SWAP_CAP_MS);
}

/** @param {PokeCode} shell */
export function noteWorld(shell, scene, owner = null) {
  shell.scene = scene ?? EMPTY_SCENE;
  const signature = sceneKey(shell.scene);
  const ownerChanged = (owner?.file ?? null) !== (shell.owner?.file ?? null);
  shell.owner = owner;
  if (signature === shell.sceneSignature && !ownerChanged) return;
  shell.sceneSignature = signature;
  shell.queueGlass();
}

/** @param {PokeCode} shell */
export function noteBackdrop(shell, backdrop) {
  const text = JSON.stringify(backdrop);
  if (text === shell.backdropText) return;
  shell.backdropText = text;
  shell.backdrop = backdrop;
  shell.queueDock();
}

/** @param {PokeCode} shell */
export function sceneFonts(shell) {
  return modelSceneFonts(shell.look?.fonts);
}

/** @param {PokeCode} shell */
export function sceneFrames(shell) {
  if (shell.look === null) return null;
  return shownLook(shell).frames;
}

/** @param {PokeCode} shell */
export function drawerPolicy(shell) {
  return transitionPolicy(shell.reduced() || shell.swapping, "chat");
}
