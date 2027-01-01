/** @import { PokeCode } from "../pokecode.js" */
import { noop } from "../utils/noop.js";
import { signIn, trustFolder, dismissEngine } from "./engine-link.js";
import { moveChat } from "./chats.js";
import { goToChatTab, openUntabbed } from "./open-chat.js";
import { issueOf } from "./open-issue.js";
import { touch } from "./frame.js";
import { elsewhereFacts, targetTab } from "./reason-card.js";

const DRAFT_OPS = new Set(["send", "bash"]);

/** @param {PokeCode} shell */
function tryAgain(shell) {
  const active = shell.active();
  const issue = issueOf(shell, active);
  if (issue !== null) {
    shell.openIssue = null;
    issue.retry();
    touch(shell);
    return;
  }
  const failed = shell.link.trouble.of(active.chat);
  const down = shell.link.outage() !== null || failed === null;
  if (!down && DRAFT_OPS.has(failed.op)) {
    const { op, args } = failed;
    shell.sendInbox("send-again", { op, args, sent: () => dismissEngine(shell) });
    return;
  }
  dismissEngine(shell);
  if (down) {
    shell.link.restart();
    return;
  }
  shell.link.request(failed.op, failed.args).catch(noop);
}

/** @param {PokeCode} shell */
function goToIt(shell) {
  const tab = targetTab(shell, shell.active());
  if (tab === null) return;
  shell.openIssue = null;
  goToChatTab(shell, tab);
}

/** @param {PokeCode} shell */
function openIt(shell) {
  const { chat } = elsewhereFacts(shell, shell.active());
  if (!chat) return;
  shell.openIssue = null;
  dismissEngine(shell);
  openUntabbed(shell, chat);
  touch(shell);
}

/** @param {PokeCode} shell */
function move(shell) {
  const issue = issueOf(shell, shell.active());
  if (issue === null) return;
  shell.openIssue = null;
  moveChat(
    shell,
    { tab: issue.tab, chat: issue.chat, title: issue.title },
    { warned: issue.reason === "background" }
  );
  touch(shell);
}

/** @param {PokeCode} shell */
function sendAnyway(shell) {
  const issue = issueOf(shell, shell.active());
  if (issue === null) return;
  shell.openIssue = null;
  shell.sendInbox("send-anyway", { chat: issue.chat, args: issue.args });
}

/** @param {PokeCode} shell */
function restart(shell) {
  if (shell.link.restarting()) return;
  dismissEngine(shell);
  shell.cx.spawn(async (task) => {
    await shell.link.restartEngine().catch(noop);
    touch(shell);
    task.notify();
  });
}

/** @param {PokeCode} shell */
function dismiss(shell) {
  shell.hiddenOutage = shell.link.outage()?.reason ?? null;
  shell.openIssue = null;
  dismissEngine(shell);
}

export const CARD_ACTIONS = Object.freeze({
  dismiss,
  move,
  sendanyway: sendAnyway,
  restart,
  again: tryAgain,
  goto: goToIt,
  opentab: openIt,
  trust: trustFolder,
  signin: signIn,
  install: (shell) => {
    shell.installShown = true;
    touch(shell);
  },
});
