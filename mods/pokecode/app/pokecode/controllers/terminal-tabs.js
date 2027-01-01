/** @import { PokeCode } from "../pokecode.js" */
import { panes, run, home, spaces } from "herdr";
import { leadTarget, helperTarget } from "../pokecode.model.js";
import { beginSwap } from "./glass.js";
import { selectChatTab } from "./tabs.js";
import { apply } from "./frame.js";
import { terminalNames } from "./active.js";
import { cancelVoice } from "./pages.js";

/** @param {PokeCode} shell */
export function showTerminal(shell, tab = shell.active().tab, { auto = false } = {}) {
  if (!tab) return;
  beginSwap(shell);
  shell.openIssue = null;
  shell.visit = { tab, auto, arrived: false };
  revealTab(shell, tab);
}

/** @param {PokeCode} shell */
export function showTabChat(shell, tab = shell.active().tab) {
  if (!tab) return;
  beginSwap(shell);
  shell.visit = null;
  revealTab(shell, tab);
}

/** @param {PokeCode} shell */
export function toggleTerminal(shell, tab = shell.active().tab) {
  if (shell.visit?.tab !== tab) {
    showTerminal(shell, tab);
    return;
  }
  showTabChat(shell, tab);
}

/** @param {PokeCode} shell */
export function isTerminalAuto(shell, tab) {
  return shell.visit?.tab === tab && shell.visit.auto;
}

/** @param {PokeCode} shell */
function revealTab(shell, tab) {
  if (tab !== shell.active().tab) selectChatTab(shell, tab);
  shell.page = "chat";
  shell.ui = { ...shell.ui, open: true, page: "chat" };
  apply(shell);
}

/** @param {PokeCode} shell */
export function goToAgentTab(shell, agent) {
  const tab = panes().find((pane) => pane.terminal === agent.terminal)?.tab ?? null;
  if (agent.kind === "helper" || tab === null) {
    run("agent.focus", { terminal: agent.terminal });
    return;
  }
  showChat(shell, tab);
}

/** @param {PokeCode} shell */
export function targetContext(shell) {
  return {
    kinds: shell.game.kinds(),
    home: home(),
    chats: new Map(shell.link.summaries().map((chat) => [chat.chat, chat])),
    agents: shell.game.listed(),
    files: shell.game.files(),
    spaces: spaces(),
    names: terminalNames(shell),
  };
}

/** @param {PokeCode} shell */
export function openLead(shell, key) {
  if (!shell.ready) return;
  const target = leadTarget(key, targetContext(shell));
  if (target.type === "chat") showChat(shell, target.tab);
  if (target.type === "agent") showAgent(shell, target.ref);
}

/** @param {PokeCode} shell */
export function openHelper(shell, key) {
  if (!shell.ready || key === null) return;
  const helper = shell.game.helpers().find((candidate) => candidate.key === key);
  if (helper) showAgent(shell, helperTarget(helper, targetContext(shell)).ref);
}

/** @param {PokeCode} shell */
export function showChat(shell, tab) {
  if (tab) selectChatTab(shell, tab);
  shell.page = "chat";
  shell.ui = { ...shell.ui, open: true, page: "chat" };
  apply(shell);
}

/** @param {PokeCode} shell */
export function openSubagent(shell, item) {
  const wanted = shell.game
    .helpers()
    .filter(
      (helper) => helper.text === item.description && (!item.kind || helper.type === item.kind)
    );
  const helper = wanted.sort((a, b) => b.started - a.started)[0];
  if (helper) showAgent(shell, helperTarget(helper, targetContext(shell)).ref);
}

/** @param {PokeCode} shell */
export function showAgent(shell, ref) {
  cancelVoice(shell);
  shell.agent = ref;
  shell.page = "agent";
  shell.ui = { ...shell.ui, open: true, page: "agent" };
  apply(shell);
}

/** @param {PokeCode} shell */
export function leaveTerminal(shell) {
  shell.visit = null;
}
