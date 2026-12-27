/** @import { PokeCode } from "../pokecode.js" */
import { spaces, focused, panes } from "herdr";
import { frameRects, signatureOf } from "../utils/props.js";
import { expectedTab as modelExpectedTab, expectTab } from "../pokecode.model.js";
import {
  selectTab,
  tabEntries,
  reconcileChats,
  syncTitles,
  renameTab,
} from "../../../features/chat/utils/tabs.js";
import { FOCUS_CLAIM_MS } from "../pokecode.constants.js";
import { noop } from "../utils/noop.js";
import { markSwitch } from "../../../shared/lib/io/stats.js";
import { syncBench } from "./bench.js";
import { compute } from "./active.js";
import { syncDock, syncBar, focusDock } from "./dock.js";
import { dropLeftSuggestion, composerProps } from "./composer-link.js";
import { syncProgress } from "./progress.js";

/** @param {PokeCode} shell */
export function expectedTab(shell) {
  return modelExpectedTab(shell.expected, spaces(), Date.now());
}

/** @param {PokeCode} shell */
export function selectChatTab(shell, tab) {
  selectTab(shell.write, tab);
  if (shell.pokecode.readOnlyHerdr === true) return;
  shell.expected = expectTab(spaces(), tab, Date.now());
}

/** @param {PokeCode} shell */
export function tabSwitched(shell) {
  markSwitch();
  shell.sounds?.cue("tabSwitch");
}

/** @param {PokeCode} shell */
export function tabChanged(shell) {
  syncChildren(shell);
}

/** @param {PokeCode} shell */
export function syncChildren(shell) {
  if (!shell.ready) return;
  if (shell.expected !== null && Date.now() >= shell.expected.until) shell.expected = null;
  shell.refreshDock();
  const rects = frameRects(shell);
  syncBench(shell, rects);
  shell.current = compute(shell);
  try {
    const active = shell.current;
    syncDock(shell, active);
    syncBar(shell, active);
    noteFocus(shell, active);
    dropLeftSuggestion(shell, active);
    syncProgress(shell, active);
    const signature = signatureOf(shell, rects, active);
    if (signature === shell.signature) return;
    shell.signature = signature;
    shell.sent.sidebar = shell.sidebarProps(rects);
    shell.sent.chat = shell.chatProps(rects);
    shell.sidebar.set_props(shell.sent.sidebar);
    shell.composer.set_props(composerProps(shell, active));
    shell.inboxSent = shell.inbox.seq;
    shell.chat.set_props(shell.sent.chat);
  } finally {
    shell.current = null;
    shell.timers.resume();
  }
}

/** @param {PokeCode} shell */
function noteFocus(shell, view) {
  const rule = shell.focusRule;
  const asking = shell.askHub.pending === true;
  const now = Date.now();
  const docked = shell.dock.shown;
  const entering = view.tab !== rule.tab || (rule.askOpen && !asking) || (rule.docked && !docked);
  if (entering) rule.until = now + FOCUS_CLAIM_MS;
  rule.tab = view.tab;
  rule.askOpen = asking;
  rule.docked = docked;
  if (docked) {
    focusDock(shell, view);
    return;
  }
  shell.dockFocus = { tab: view.tab, shown: false };
  if (now >= rule.until || !shell.ui.open || shell.page !== "chat") return;
  claimFocus(shell, view, { asking, entering });
}

/** @param {PokeCode} shell */
function claimFocus(shell, view, { asking, entering }) {
  const rule = shell.focusRule;
  if (shell.inbox.seq !== shell.inboxSent) return;
  if (shell.composer?.focused === true) {
    rule.until = 0;
    return;
  }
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

/** @param {PokeCode} shell */
export function reconcile(shell) {
  if (shell.link.status() !== "up") return;
  const tabs = tabEntries(spaces(), panes());
  const chats = shell.link.summaries();
  for (const chat of reconcileChats(chats, tabs).archived) archive(shell, chat);
  const { renames, adopted } = syncTitles(chats, tabs, shell.applied);
  for (const item of renames) {
    shell.applied.set(item.tab, item.name);
    renameTab(shell.write, item.tab, item.name);
  }
  for (const item of adopted) shell.link.request("rename", item).catch(noop);
}

/** @param {PokeCode} shell */
function archive(shell, chat) {
  if (shell.closing.has(chat)) return;
  shell.closing.add(chat);
  shell.link
    .request("close", { chat })
    .catch(noop)
    .finally(() => shell.closing.delete(chat));
}
