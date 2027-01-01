/** @import { PokeCode } from "../pokecode.js" */
import { drawerSettleMs } from "../../../shared/ui/glass.js";
import { uiText } from "../pokecode.model.js";
import { writeHidden } from "../../../shared/lib/io/hidden.js";
import { noteUi } from "./held-state.js";

/** @param {PokeCode} shell */
export function touch(shell) {
  shell.syncChildren();
  shell.cx.notify();
}

/** @param {PokeCode} shell */
export function windowStates(shell) {
  return { chat: shell.ui.open, bench: shell.ui.bench.open };
}

/** @param {PokeCode} shell */
export function apply(shell) {
  shell.windowCues.track(windowStates(shell));
  shell.moved = true;
  shell.settleTask?.cancel();
  shell.settleTask = shell.cx.timer.after(drawerSettleMs(shell.reduced()), () => endMove(shell));
  save(shell);
  shell.syncCard();
  shell.syncUsage();
  shell.syncRadio();
  shell.syncChildren();
  shell.changed(shell.cx);
}

/** @param {PokeCode} shell */
export function save(shell) {
  if (shell.uiSaved === undefined) return noteUi(shell);
  const text = uiText(shell.ui);
  if (text === shell.uiSaved) return;
  const known = shell.uiSaved;
  shell.uiSaved = text;
  writeHidden(shell.uiPath, text, known);
}

/** @param {PokeCode} shell */
function endMove(shell) {
  shell.settleTask = null;
  shell.moved = false;
  shell.syncGlass();
  shell.cx.notify();
}

/** @param {PokeCode} shell */
export function onSize(shell) {
  shell.settleTask?.cancel();
  shell.settleTask = null;
  shell.moved = false;
  shell.refreshDock();
  shell.syncChildren();
}

/** @param {PokeCode} shell */
export function measured(shell, patch) {
  const [[key, value]] = Object.entries(patch);
  if (shell.composerLayout[key] === value) return;
  shell.composerLayout = { ...shell.composerLayout, [key]: value };
}
