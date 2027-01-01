/** @import { PokeCode } from "../pokecode.js" */
import { spaces, panes } from "herdr";
import { INSTALL_STEPS, REASONS, reasonOfNotice } from "../../../features/engine/utils/reasons.js";
import { openTabOf } from "../../../shared/lib/sessions/open-chats.js";
import { DEFAULT_ID } from "../../../shared/lib/harness/harness.js";
import { chatTabOf, tabEntries } from "../../../features/chat/utils/tabs.js";
import { issueOf } from "./open-issue.js";

const LEFT_SPACE = "The new space is still open.";
const NOT_OPENED = "PokeCode could not open that chat.";
const ENGINE_VIEWS = new Set(["engine", "none"]);
const RESTARTING = Object.freeze({ key: "restart", label: "Restarting…", disabled: true });

export const liveTabs = () => tabEntries(spaces(), panes());

/** @param {PokeCode} shell */
export function elsewhereTab(shell, { where, terminal, chat }) {
  if (where === "herdr") return panes().find((pane) => pane.terminal === terminal)?.tab ?? null;
  if (where === "engine") return chatTabOf(shell.link.state.chats.get(chat)?.meta, liveTabs());
  return null;
}

export function runningTab(shell, meta) {
  if (meta?.state !== "terminal" || !meta.session) return null;
  const open = openTabOf({
    session: meta.session,
    harness: DEFAULT_ID,
    resolved: shell.sticky,
    intents: shell.intents,
    spaces: spaces(),
    panes: panes(),
    now: Date.now(),
  });
  if (open === null || open.pending) return null;
  return open;
}

function noticeReason(shell, active) {
  const notice = shell.link.state.chats.get(active.chat)?.notice;
  const reason = reasonOfNotice(notice);
  if (reason === "trust" && active.meta?.state !== "error") return null;
  return reason;
}

function outageReason(shell) {
  const reason = shell.link.outage()?.reason ?? null;
  if (reason === null) {
    shell.hiddenOutage = null;
    shell.installShown = false;
  }
  return reason === shell.hiddenOutage ? null : reason;
}

function reasonFor(shell, active) {
  const outage = outageReason(shell);
  const ofEngine = ENGINE_VIEWS.has(active.kind);
  return (
    (ofEngine ? outage : null) ??
    noticeReason(shell, active) ??
    shell.link.trouble.of(active.chat)?.reason ??
    (ofEngine ? reasonOfNotice(shell.link.state.notice) : null)
  );
}

function contentOf(shell, reason, command) {
  if (reason === "screen") return { ...REASONS.screen, title: `${command} needs a terminal` };
  if (reason === "not_installed" && shell.installShown) return INSTALL_STEPS;
  if (reason !== "unanswered") return REASONS[reason];
  const warning = shell.link.restartWarning();
  return {
    text: warning === null ? REASONS[reason].text : `${REASONS[reason].text} ${warning}`,
    action: shell.link.restarting() ? RESTARTING : REASONS[reason].action,
  };
}

function withLeftSpace(leftSpace, reason, content) {
  if (!leftSpace) return content;
  const text = reason === "not_opened" ? NOT_OPENED : content.text;
  return { ...content, text: `${text} ${LEFT_SPACE}` };
}

/** @param {PokeCode} shell */
export function elsewhereFacts(shell, active) {
  return issueOf(shell, active) ?? shell.link.trouble.of(active.chat) ?? {};
}

/** @param {PokeCode} shell */
export function targetTab(shell, active) {
  return runningTab(shell, active.meta)?.tab ?? elsewhereTab(shell, elsewhereFacts(shell, active));
}

function lostFromView(shell, active) {
  const { where, chat } = elsewhereFacts(shell, active);
  return where === "engine" && chat ? "untabbed" : "outside";
}

function liveReason(shell, active) {
  if (runningTab(shell, active.meta) !== null) return "elsewhere";
  return reasonFor(shell, active);
}

/** @param {PokeCode} shell */
export function engineBox(shell, active = shell.active()) {
  const issue = issueOf(shell, active);
  if (issue === null && active.kind === "shell") return null;
  let reason = issue?.reason ?? liveReason(shell, active);
  if (reason === "outage") reason = shell.link.outage()?.reason ?? "unanswered";
  if (reason === "elsewhere" && targetTab(shell, active) === null)
    reason = lostFromView(shell, active);
  if (reason === null) return null;
  const content = { ...REASONS[reason], ...contentOf(shell, reason, issue?.command) };
  const shown = withLeftSpace(issue?.leftSpace, reason, content);
  const { title, text, action, also } = shown;
  const actions = also ? [action, also] : [action];
  return { kind: "engine", id: `engine-${reason}`, reason, title, text, actions };
}
