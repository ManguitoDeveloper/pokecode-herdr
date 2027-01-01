/** @import { PokeCode } from "../pokecode.js" */
import { notify } from "herdr";
import { pickBench } from "../../../features/bench/link.js";
import { PICKER_NONE } from "../pokecode.constants.js";
import { harnessOfRecord } from "../../../shared/lib/harness/harness.js";
import { unpickable, guestReason } from "./guest.js";
import { apply, save, touch } from "./frame.js";
import { setBench } from "./bench.js";
import { composerProps } from "./composer-link.js";
import { noteChoice } from "./held-state.js";

/** @param {PokeCode} shell */
export function setChat(shell, open) {
  if (!open) cancelVoice(shell);
  shell.ui = { ...shell.ui, open };
  apply(shell);
}

/** @param {PokeCode} shell */
export function setSidebar(shell, sidebar) {
  shell.ui = { ...shell.ui, sidebar };
  apply(shell);
}

/** @param {PokeCode} shell */
export function showPage(shell, page) {
  if (page !== "chat") cancelVoice(shell);
  shell.page = page;
  shell.ui = { ...shell.ui, open: true, page };
  noteChoice(shell, "page", "open");
  if (page === "radio") sendInbox(shell, "radio-focus");
  apply(shell);
}

/** @param {PokeCode} shell */
export function setPage(shell, name) {
  if (name === "agent" && shell.agent === null) return;
  shell.page = name;
  shell.ui = { ...shell.ui, page: name };
  save(shell);
  shell.syncUsage();
  shell.syncRadio();
  touch(shell);
}

/** @param {PokeCode} shell */
export function sendInbox(shell, action, text = null) {
  shell.inbox = { seq: shell.inbox.seq + 1, action, text };
  touch(shell);
}

/** @param {PokeCode} shell */
export function showPicker(shell, kind) {
  const { terminal, chip } = shell.active();
  if (terminal === null && chip?.kind !== "chat") {
    notify({ title: "Chat", body: PICKER_NONE, level: "warning" });
    return;
  }
  const guest = terminal === null ? null : unpickable(shell, terminal.address);
  if (guest !== null) {
    notify({ title: "Chat", body: guestReason(guest), level: "warning" });
    return;
  }
  shell.leaveTerminal();
  shell.page = "chat";
  shell.ui = { ...shell.ui, open: true, page: "chat" };
  shell.inbox = { seq: shell.inbox.seq + 1, action: kind, text: null };
  apply(shell);
}

/** @param {PokeCode} shell */
export function showHistory(shell) {
  if (harnessOfRecord(shell.active().chip).resume === null) return;
  showInbox(shell, "history");
}

/** @param {PokeCode} shell */
export function showTabMenu(shell) {
  showInbox(shell, "tab-menu");
}

/** @param {PokeCode} shell */
function showInbox(shell, action) {
  shell.leaveTerminal();
  shell.page = "chat";
  shell.ui = { ...shell.ui, open: true, page: "chat" };
  shell.inbox = { seq: shell.inbox.seq + 1, action, text: null };
  apply(shell);
}

/** @param {PokeCode} shell */
export function openView(shell, view) {
  const next = pickBench(shell.ui.bench, view);
  setBench(shell, next, { show: next.open });
}

/** @param {PokeCode} shell */
export function cancelVoice(shell) {
  shell.inbox = { seq: shell.inbox.seq + 1, action: "voice-cancel", text: null };
  if (shell.ready) shell.composer.set_props(composerProps(shell, shell.active()));
}
