/** @import { PokeCode } from "../pokecode.js" */
import { spaces, panes } from "herdr";
import { frameRects, signatureOf } from "../utils/props.js";
import { expectedTab as modelExpectedTab, expectTab } from "../pokecode.model.js";
import {
  selectTab,
  tabEntries,
  reconcileChats,
  syncTitles,
  renameTab,
} from "../../../features/chat/utils/tabs.js";
import { RESEND_MS } from "../pokecode.constants.js";
import { noop } from "../utils/noop.js";
import { markSwitch } from "../../../shared/lib/io/stats.js";
import { safely } from "../../../shared/lib/io/safely.js";
import { syncBench } from "./bench.js";
import { compute } from "./active.js";
import { syncDock, syncBar } from "./dock.js";
import { noteFocus } from "./focus.js";
import { showExpectedTerminal } from "./terminal-once.js";
import { syncHeld } from "./held.js";
import { noteTurns, composerProps } from "./composer-link.js";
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
  safely("dock", () => shell.refreshDock());
  const rects = safely("view", () => frameRects(shell)) ?? null;
  safely("bench", () => syncBench(shell, rects));
  safely("turns", () => noteTurns(shell));
  safely("expected-terminal", () => showExpectedTerminal(shell));
  shell.current = safely("view", () => compute(shell)) ?? null;
  try {
    const active = shell.current;
    safely("dock", () => syncDock(shell, active));
    safely("held", () => syncHeld(shell, active));
    safely("bar", () => syncBar(shell, active));
    safely("focus", () => noteFocus(shell, active));
    safely("progress", () => syncProgress(shell, active));
    sendProps(shell, rects, active);
  } finally {
    shell.current = null;
    shell.timers.resume();
  }
}

/** @param {PokeCode} shell */
function sendProps(shell, rects, active) {
  const signature = safely("view", () => signatureOf(shell, rects, active));
  if (signature !== undefined && signature === shell.signature) return;
  const { unsent } = shell;
  if (unsent !== null && unsent.signature === signature && Date.now() < unsent.until) return;
  const sent = [
    safely("sidebar", () => {
      shell.sent.sidebar = shell.sidebarProps(rects);
      shell.sidebar.set_props(shell.sent.sidebar);
      return true;
    }),
    safely("composer", () => {
      shell.composer.set_props(composerProps(shell, active));
      shell.inboxSent = shell.inbox.seq;
      return true;
    }),
    safely("chat", () => {
      shell.sent.chat = shell.chatProps(rects);
      shell.chat.set_props(shell.sent.chat);
      return true;
    }),
  ];
  const all = sent.every(Boolean);
  shell.signature = all ? signature : null;
  shell.unsent = all ? null : { signature, until: Date.now() + RESEND_MS };
}

/** @param {PokeCode} shell */
export function reconcile(shell) {
  if (shell.link.status() !== "up") return;
  const tabs = tabEntries(spaces(), panes());
  const chats = shell.link.summaries();
  for (const chat of reconcileChats(chats, tabs).archived) closeChat(shell, chat);
  const { renames, adopted } = syncTitles(chats, tabs, shell.applied);
  for (const item of renames) {
    shell.applied.set(item.tab, item.name);
    renameTab(shell.write, item.tab, item.name);
  }
  for (const item of adopted) shell.link.request("rename", item).catch(noop);
}

/** @param {PokeCode} shell */
export function closeChat(shell, chat) {
  if (shell.closing.has(chat)) return;
  shell.closing.add(chat);
  shell.link
    .request("close", { chat })
    .catch(noop)
    .finally(() => shell.closing.delete(chat));
}
