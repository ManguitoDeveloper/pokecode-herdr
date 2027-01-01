/** @import { PokeCode } from "../pokecode.js" */
import { run } from "herdr";
import { chatShown } from "../utils/props.js";
import { terminalLayout } from "../../../shared/store/terminal-layout.js";
import { herdrMismatchSaver } from "../../../features/terminal/controllers/screen-log.js";
import { closeTab, selectTab } from "../../../features/chat/utils/tabs.js";
import { fileTarget } from "../../../features/chat/components/agent.view.js";
import { chatParked } from "../pokecode.model.js";
import { noop } from "../utils/noop.js";
import { measured, touch } from "./frame.js";
import { closeChat, selectChatTab } from "./tabs.js";
import { setPage, setChat, openView } from "./pages.js";
import {
  newClaudeTab,
  openTab,
  renameChip,
  moveChat,
  bringBack,
  wakeChat,
  screenCommandIssue,
} from "./chats.js";
import { showChat, openSubagent, goToAgentTab } from "./terminal-tabs.js";
import { terminalAnswer } from "./screen.js";
import { retryLink } from "./engine-link.js";
import { CARD_ACTIONS } from "./card-actions.js";
import { openFileInBench, revealInBench } from "./bench.js";
import { toggleMenu } from "./menu.js";
import { openRadioPage, hoverIsland, hudHover, hudPress } from "./hud.js";
import { openPillMenu } from "./pill-menu.js";
import { reuse, sendNow, unqueue } from "./typed-wait.js";

/** @param {PokeCode} shell */
export function makeHandlers(shell) {
  return {
    leave: () => shell.rootFocus.focus(),
    focusComposer: () => shell.sendInbox("focus"),
    composed: (composed) => measured(shell, { composed }),
    footer: (footer) => measured(shell, { footer }),
    select: (chip) => {
      selectChatTab(shell, chip.tab);
      setPage(shell, "chat");
    },
    close: (chip) => {
      if (chip.kind === "chat") closeChat(shell, chip.chat);
      closeTab(shell.write, chip.tab);
    },
    newClaudeTab: () => newClaudeTab(shell),
    newChatIn: (scope) => newClaudeTab(shell, scope),
    wake: (chat) => wakeChat(shell, chat),
    screenCommand: (chat, command, args) => screenCommandIssue(shell, chat, command, args),
    openTab: (args) => openTab(shell, args),
    rename: (chip, parsed) => renameChip(shell, chip, parsed),
    page: (name) => setPage(shell, name),
    progressTopic: (topic) => shell.progress?.choose(topic),
    openHelper: (key) => shell.openHelper(key),
    hide: () => setChat(shell, false),
    pin: (chat, pinned) => shell.link.request("pin", { chat, pinned }).catch(noop),
    openSession: (args) => shell.openSession(args),
    terminal: (chip) => moveChat(shell, chip),
    retry: () => retryLink(shell),
    watch: (chip) => {
      const lead = shell.game.listed().find((agent) => agent.tab === chip.tab);
      if (lead) shell.openLead(lead.address);
    },
    openTerminal: (chip) => shell.showTerminal(chip?.tab),
    showTerminal: (tab, options) => shell.showTerminal(tab, options),
    showTabChat: (tab) => shell.showTabChat(tab),
    openMain: (chip) => {
      if (shell.pokecode.readOnlyHerdr === true) return;
      run("layout.switch", { name: terminalLayout() });
      selectTab(shell.write, chip.tab);
    },
    bringBack: (chat) => bringBack(shell, chat),
    suggest: (text) => shell.sendInbox("insert", text),
    keepText: (text) => shell.sendInbox("append", text),
    reuse: (text, _cx, images, id) => reuse(shell, { text, images, id }),
    sendNow: () => sendNow(shell),
    unqueue: (id) => unqueue(shell, id),
    openChat: (chat) => showChat(shell, shell.link.state.chats.get(chat)?.meta?.tab ?? null),
    dismiss: (tier) => {
      shell.dismissedTier = tier;
      touch(shell);
    },
    openAgent: (item) => openSubagent(shell, item),
    terminalAnswer: (args) => terminalAnswer(shell, args),
    logMismatch: (text) => herdrMismatchSaver(text).catch(noop),
    engine: (key, ask) => {
      if (key === "retry") retryLink(shell);
      if (Object.hasOwn(CARD_ACTIONS, key)) CARD_ACTIONS[key](shell);
      if (key === "terminal") shell.showTerminal(undefined, { auto: ask?.dialog === true });
      touch(shell);
    },
    openFile: (file) => {
      const target = fileTarget(file);
      openFileInBench(shell, target.path, target.kind);
    },
    goToTab: (agent) => goToAgentTab(shell, agent),
    revealFile: (target) => revealInBench(shell, target.path, target.folder, target.line),
  };
}

/** @param {PokeCode} shell */
export function chatTarget(shell) {
  const visible = chatShown(shell) && shell.page === "chat" && !chatParked(shell.ui, shell.moved);
  return { open: visible, rect: shell.frame?.rects.chat ?? null, ...shell.composerLayout };
}

/** @param {PokeCode} shell */
export function hudHandlers(shell) {
  return {
    onMenu: (id) => {
      shell.game.picker.open(id);
      shell.cx.notify();
    },
    onHome: () => shell.game.home(shell.cx),
    onView: (view) => openView(shell, view),
    onTheme: () => shell.toggleLook("mode"),
    onStartMenu: () => toggleMenu(shell),
    onRadio: () => openRadioPage(shell),
    onRadioHover: (hovered) => hoverIsland(shell, hovered),
    onRadioEscape: () => shell.island.escape(),
    onShowChat: () => setChat(shell, true),
    onPillMenu: (pill, at) => openPillMenu(shell, pill, at),
    onHudHover: (id, hovered) => hudHover(shell, id, hovered),
    onHudPress: (id, pressed) => hudPress(shell, id, pressed),
    onHudProbe: () => shell.cx.timer.after(0, () => shell.cx.notify()),
  };
}

/** @param {PokeCode} shell */
export function islandHandlers(shell) {
  return {
    ...shell.radioHandlers,
    onRadio: () => openRadioPage(shell),
    onHover: (hovered) => hoverIsland(shell, hovered),
  };
}
