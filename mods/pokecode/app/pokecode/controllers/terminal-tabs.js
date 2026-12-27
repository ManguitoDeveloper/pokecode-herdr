/** @import { PokeCode } from "../pokecode.js" */
import { panes, notify, run, home, spaces } from "herdr";
import { withMode, MODE, withoutMode } from "../utils/tab-layout.js";
import { SHELL_REASONS } from "../../../features/terminal/controllers/shell.js";
import { leadTarget, helperTarget } from "../pokecode.model.js";
import { ASK_COMMAND } from "../pokecode.constants.js";
import { beginSwap } from "./glass.js";
import { setModes } from "./dock.js";
import { selectChatTab } from "./tabs.js";
import { apply } from "./frame.js";
import { terminalNames } from "./active.js";
import { cancelVoice } from "./pages.js";

/** @param {PokeCode} shell */
export function showTerminal(shell, tab = shell.active().tab, { auto = false } = {}) {
  if (!tab) return;
  beginSwap(shell);
  if (!auto) forgetFlip(shell, tab);
  setModes(shell, withMode(shell.modes, tab, auto ? MODE.auto : MODE.manual));
  revealTab(shell, tab);
}

/** @param {PokeCode} shell */
export function showTabChat(shell, tab = shell.active().tab) {
  if (!tab) return;
  beginSwap(shell);
  forgetFlip(shell, tab);
  setModes(shell, withoutMode(shell.modes, tab));
  revealTab(shell, tab);
}

/** @param {PokeCode} shell */
export function toggleTerminal(shell, tab = shell.active().tab) {
  if (shell.modes[tab] === undefined) {
    showTerminal(shell, tab);
    return;
  }
  showTabChat(shell, tab);
}

/** @param {PokeCode} shell */
function forgetFlip(shell, tab) {
  for (const pane of panes()) {
    if (pane.tab === tab && pane.terminal) shell.flip.manual(pane.terminal);
  }
}

/** @param {PokeCode} shell */
export function isTerminalAuto(shell, tab) {
  return shell.modes[tab] === MODE.auto;
}

/** @param {PokeCode} shell */
function revealTab(shell, tab) {
  if (tab !== shell.active().tab) selectChatTab(shell, tab);
  shell.page = "chat";
  shell.ui = { ...shell.ui, open: true, page: "chat" };
  apply(shell);
}

/** @param {PokeCode} shell */
export function askClaude(shell) {
  const { shell: terminal } = shell.active();
  if (!shell.dock.shown || terminal === null) return;
  const pane = panes().find((candidate) => candidate.terminal === terminal.address);
  if (pane?.program?.shell !== true) {
    notify({ title: "Terminal", body: SHELL_REASONS.notPrompt, level: "warning" });
    return;
  }
  shell.shellRoute
    .send(terminal.address, ASK_COMMAND)
    .catch((error) =>
      notify({ title: "Terminal", body: String(error?.message ?? error), level: "warning" })
    );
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
  const { tab } = shell.active();
  setModes(shell, withoutMode(shell.modes, tab));
}
