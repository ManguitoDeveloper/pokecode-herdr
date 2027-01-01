/** @import { PokeCode } from "../pokecode.js" */
import { focused } from "herdr";
import { FOCUS_CLAIM_MS } from "../pokecode.constants.js";
import { focusDock, terminalWanted } from "./dock.js";

/** @param {PokeCode} shell */
export function noteFocus(shell, view) {
  const rule = shell.focusRule;
  const asking = shell.askHub.pending === true;
  const now = Date.now();
  const docked = shell.dock.shown;
  const entering = view.tab !== rule.tab || (rule.askOpen && !asking) || (rule.docked && !docked);
  if (entering) rule.until = now + FOCUS_CLAIM_MS;
  rule.tab = view.tab;
  rule.askOpen = asking;
  rule.docked = docked;
  const wanted = terminalWanted(shell, view);
  if (docked && wanted) {
    focusDock(shell, view);
    return;
  }
  shell.dockFocus = { tab: view.tab, shown: false };
  if (docked || wanted) return;
  if (now >= rule.until || !shell.ui.open || shell.page !== "chat") return;
  claimFocus(shell, view, { asking, entering });
}

/** @param {PokeCode} shell */
function claimFocus(shell, view, { asking, entering }) {
  if (shell.inbox.seq !== shell.inboxSent) return;
  if (shell.askHub.focused()) return;
  if (asking) {
    if (focused()?.terminal) shell.askHub.take(shell.cx);
    return;
  }
  if (!view.composer.enabled) {
    if (focused()?.terminal) shell.rootFocus.focus();
    return;
  }
  if (!entering && !focused()?.terminal) return;
  shell.inbox = { seq: shell.inbox.seq + 1, action: "focus", text: null };
}
