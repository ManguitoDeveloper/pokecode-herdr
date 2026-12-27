/** @import { PokeCode } from "../pokecode.js" */
import { panes } from "herdr";
import { frameRects } from "../utils/props.js";
import { benchParked } from "../pokecode.model.js";
import Bench from "../../../features/bench/bench.js";
import { openTarget, revealTarget, hideBench } from "../../../features/bench/link.js";
import { windowActive } from "../../../shared/lib/io/front.js";
import { activeSpace } from "./active.js";
import { benchRootOf, createBenchRoot } from "./bench-root.js";
import { shownLook } from "./look.js";
import { apply, save, touch } from "./frame.js";
import { attachItems } from "./composer-link.js";

/** @param {PokeCode} shell */
function benchRoot(shell) {
  return shell.benchRoot.current();
}

/** @param {PokeCode} shell */
function benchProps(shell, rects) {
  const parked = benchParked(shell.ui, shell.moved);
  const props = {
    rect: rects?.bench,
    open: shell.ui.bench.open,
    parked,
    view: shell.ui.bench.view,
    root: benchRoot(shell),
    look: shownLook(shell),
    blur: shell.scene.blur,
    world: shell.scene.world,
    zoom: shell.scene.zoom,
    inner: shell.glassInner(),
    inFront: windowActive(),
    bridge: shell.benchBridge,
    handlers: shell.benchHandlers,
  };
  return props;
}

export function makeBenchRoot() {
  return createBenchRoot({ read: () => benchRootOf(activeSpace(), panes()) });
}

/** @param {PokeCode} shell */
export function ensureBench(shell, request) {
  if (shell.bench !== null) return;
  const rects = frameRects(shell);
  shell.benchSignature = benchSignatureOf(shell, rects);
  shell.sent.bench = { ...benchProps(shell, rects), request };
  shell.bench = shell.cx.new(Bench, shell.sent.bench);
}

/** @param {PokeCode} shell */
function benchSignatureOf(shell, rects) {
  return JSON.stringify([
    rects.bench,
    shell.ui.bench,
    benchParked(shell.ui, shell.moved),
    shownLook(shell),
    benchRoot(shell),
    windowActive(),
  ]);
}

/** @param {PokeCode} shell */
export function syncBench(shell, rects) {
  if (shell.bench === null) return;
  const signature = benchSignatureOf(shell, rects);
  if (signature === shell.benchSignature) return;
  shell.benchSignature = signature;
  shell.sent.bench = { ...benchProps(shell, rects), request: null };
  shell.bench.set_props(shell.sent.bench);
}

/** @param {PokeCode} shell */
export function setBench(shell, next, { show = false, request = null } = {}) {
  const existed = shell.bench !== null;
  shell.ui = { ...shell.ui, bench: next };
  if (next.open) ensureBench(shell, request);
  apply(shell);
  if (!next.open) {
    shell.rootFocus.focus();
    return;
  }
  if (!existed) return;
  if (show) shell.benchBridge.show(next.view);
  if (request !== null) shell.benchBridge.open(request);
}

/** @param {PokeCode} shell */
export function openFileInBench(shell, path, kind, line) {
  const request = openTarget(path, kind, line);
  if (request === null) return;
  setBench(shell, { ...shell.ui.bench, open: true }, { request });
}

/** @param {PokeCode} shell */
export function revealInBench(shell, path, folder, line) {
  const request = revealTarget(path, folder, line);
  if (request === null) return;
  setBench(shell, { ...shell.ui.bench, open: true, view: "explorer" }, { request });
}

/** @param {PokeCode} shell */
function benchViewed(shell, view) {
  if (shell.ui.bench.view === view) return;
  shell.ui = { ...shell.ui, bench: { ...shell.ui.bench, view } };
  save(shell);
  touch(shell);
}

/** @param {PokeCode} shell */
export function toggleBench(shell) {
  if (shell.ui.bench.open) {
    setBench(shell, hideBench(shell.ui.bench));
    return;
  }
  setBench(shell, { ...shell.ui.bench, open: true });
}

/** @param {PokeCode} shell */
export function makeBenchHandlers(shell) {
  return {
    hide: () => setBench(shell, hideBench(shell.ui.bench)),
    viewed: (view) => benchViewed(shell, view),
    attach: (items, options) => attachItems(shell, items, options),
    drag: {
      press: (refs, point) => shell.dragHub.press(refs, point),
      dragged: () => shell.dragHub.dragged(),
      cancel: () => shell.dragHub.cancel(),
    },
  };
}
