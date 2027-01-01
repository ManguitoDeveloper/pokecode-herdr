/** @import { PokeCode } from "../pokecode.js" */
import { setShared } from "herdr";
import { BOOT_KEY, parseAlive } from "../../../features/sidebar/utils/default-space.js";
import { followLook } from "../../../features/look/utils/appearance.js";
import { SIZES } from "../../../shared/theme/tokens.js";
import { defaultUi, parseUi } from "../pokecode.model.js";
import { flatLook, flatUi, keepTouched } from "../utils/held.js";
import { noteUi } from "./held-state.js";
import { apply, touch, windowStates } from "./frame.js";
import { ensureBench } from "./bench.js";
import { lookDeps, publishLook } from "./look.js";

/** @param {PokeCode} shell */
function showUi(shell) {
  shell.windowCues.seed(windowStates(shell));
  if (shell.ui.bench.open) ensureBench(shell, null);
  apply(shell);
}

/** @param {PokeCode} shell */
function adoptUi(shell, { text, width }) {
  noteUi(shell);
  const defaults = defaultUi(SIZES.chat.width);
  const saved = parseUi(text, { ...defaults, width: width ?? defaults.width });
  const merged = keepTouched(flatUi(saved), flatUi(shell.ui), shell.uiHeld.touched);
  shell.ui = { ...defaults, ...merged };
  shell.uiHeld = null;
  shell.uiSaved = text;
  shell.page = shell.ui.page;
  if (shell.ready) showUi(shell);
}

/** @param {PokeCode} shell */
function adoptStoredLook(shell, stored) {
  const touched = shell.lookTouched;
  const merged = keepTouched(flatLook(stored), flatLook(shell.look), touched);
  shell.look = { ...shell.look, ...merged, frame: merged.frames.ui };
  shell.lookTouched = null;
  if (!shell.ready) return;
  if (touched.size > 0) publishLook(shell);
  followLook(shell.look.mode, lookDeps(shell));
  shell.syncRadio();
  touch(shell);
}

/** @param {PokeCode} shell */
function adoptBoot(shell, marker) {
  shell.boot = marker;
  if (shell.defaultSettled && shell.pokecode.readOnlyHerdr !== true) setShared(BOOT_KEY, marker);
}

/** @param {PokeCode} shell */
function adoptAlive(shell, text) {
  shell.aliveText = text;
  shell.alive = parseAlive(text);
}

/** @param {PokeCode} shell */
function adoptRoots(shell, roots) {
  shell.roots = roots;
  if (shell.ready) touch(shell);
}

/** @param {PokeCode} shell */
export function takeReads(shell, { sources, fallbackLook }, look) {
  const settle = (source, adopt) =>
    source.settle((value) => {
      if (shell.closed) return;
      try {
        adopt(shell, value);
      } catch (error) {
        shell.game.readFailed?.(error);
      }
    });
  shell.lateReads = Object.values(sources);
  shell.boot = undefined;
  shell.aliveText = undefined;
  shell.alive = null;
  shell.roots = { explorer: null };
  shell.look = { ...fallbackLook, ...look };
  shell.lookTouched = new Set();
  shell.uiSaved = undefined;
  shell.uiHeld = { last: shell.ui, touched: new Set() };
  settle(sources.boot, adoptBoot);
  settle(sources.alive, adoptAlive);
  settle(sources.roots, adoptRoots);
  settle(sources.look, adoptStoredLook);
  settle(sources.ui, adoptUi);
  shell.page = shell.ui.page;
}
