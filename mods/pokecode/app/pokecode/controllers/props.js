/** @import { PokeCode } from "../pokecode.js" */
import { home } from "herdr";
import { chatShown } from "../utils/props.js";
import { sidebarBlur, transcriptRecord, agentTitle, chatParked } from "../pokecode.model.js";
import { transitionPolicy } from "../../../shared/ui/glass.js";
import { tailRef } from "../../../shared/store/tail-store.js";
import { shownLook } from "./look.js";
import { terminalNames, crumbOf } from "./active.js";
import { showAgent, showChat } from "./terminal-tabs.js";
import { renameChat } from "./chats.js";
import { historyScope } from "./composer-link.js";
import { usageOptions } from "./usage.js";
import { progressProps } from "./progress.js";
import { radioProps } from "./radio.js";
import { engineBox } from "./reason-card.js";

/** @param {PokeCode} shell */
export function agentActionProps(shell) {
  return {
    link: shell.link,
    onPage: (ref) => showAgent(shell, tailRef(ref, home())),
    onShowChat: (tab) => showChat(shell, tab),
    onRename: (chat) => renameChat(shell, chat),
  };
}

/** @param {PokeCode} shell */
export function sidebarProps(shell, rects) {
  return {
    ...agentActionProps(shell),
    state: shell.ui.sidebar,
    rect: rects?.sidebar,
    look: shownLook(shell),
    blur: sidebarBlur(rects?.sidebar, shell.scene),
    transition: transitionPolicy(shell.reduced(), "sidebar"),
    helpers: shell.game.helpers(),
    kinds: shell.game.kinds(),
    transcripts: transcriptRecord(shell.game.files()),
    harnesses: shell.game.harnesses?.(),
    names: terminalNames(shell),
    activeChat: shell.active().chat,
    waiting: shell.held.waiting,
    onPeek: (rect) => {
      shell.peekRect = rect;
    },
    onLeave: () => shell.rootFocus.focus(),
    onWindow: () => shell.windowCues.opened(),
  };
}

/** @param {PokeCode} shell */
export function agentProp(shell) {
  if (shell.agent === null) return null;
  const pair = shell.game.portraits?.(shell.agent) ?? null;
  if (shell.agent.kind !== "lead") return { ...shell.agent, pair };
  return { ...shell.agent, title: agentTitle(shell.agent, terminalNames(shell)), pair };
}

/** @param {PokeCode} shell */
export function chatProps(shell, rects) {
  const active = shell.active();
  return {
    open: chatShown(shell),
    swap: shell.swapping,
    dockable: shell.dock.present,
    rect: rects?.chat,
    view: active,
    isShell: shell.isShell,
    readOnly: shell.pokecode.readOnlyHerdr === true,
    names: shell.ui.names,
    composerReason: active.terminal === null ? null : shell.composerReason(active.terminal.address),
    crumb: crumbOf(shell, active),
    parked: chatParked(shell.ui, shell.moved),
    page: shell.page,
    agent: agentProp(shell),
    link: shell.link,
    look: shownLook(shell),
    state: shell.link.state,
    history: historyScope(active),
    inbox: shell.inbox,
    composer: shell.composer,
    walker: shell.walker,
    askHub: shell.askHub,
    held: shell.held.tabs,
    usage: usageOptions(shell),
    progress: progressProps(shell, active),
    radio: shell.page === "radio" ? radioProps(shell) : null,
    engine: engineBox(shell, active),
    blur: shell.scene.blur,
    world: shell.scene.world,
    zoom: shell.scene.zoom,
    owner: shell.owner,
    roots: shell.roots,
    inner: shell.glassInner(),
    handlers: shell.handlers,
  };
}
