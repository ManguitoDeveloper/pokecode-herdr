/** @import { PokeCode } from "../pokecode.js" */
import { spaces, panes, terminals, home } from "herdr";
import { bindIntents, provenTabs, resolveTabs } from "../../../shared/lib/sessions/claude-tabs.js";
import { busyTabs, chatLeads as modelChatLeads } from "../pokecode.model.js";
import { chatView, metasOf } from "../../../features/chat/chat.model.js";
import { namesByTab, namesByTerminal } from "../../../features/terminal/utils/chat.js";
import { markSpace } from "../../../shared/utils/waiting.js";
import { adoptWaitingNames } from "./waiting-names.js";
import { waitingEntries } from "./typed-wait.js";
import { placeHeld } from "./held.js";

/** @param {PokeCode} shell */
export function active(shell) {
  return shell.current ?? compute(shell);
}

export function activeSpace() {
  return spaces().find((space) => space.active) ?? null;
}

/** @param {PokeCode} shell */
export function compute(shell) {
  const space = activeSpace();
  const state = shell.link?.state ?? { chats: new Map(), summaries: new Map() };
  const allPanes = panes();
  const allSpaces = spaces();
  shell.seenSpaces = allSpaces;
  const now = Date.now();
  const claude = shell.game.claude();
  const files = shell.game.files();
  adoptWaitingNames(
    shell,
    allSpaces.flatMap((entry) => entry.tabs),
    allPanes,
    files
  );
  shell.intents = bindIntents(shell.intents, allSpaces, now, provenTabs(shell.sticky));
  shell.sticky = resolveTabs({
    tabs: allSpaces.flatMap((entry) => entry.tabs),
    panes: allPanes,
    files,
    claude,
    intents: shell.intents,
    previous: shell.sticky,
    now,
  });
  shell.held = placeHeld(state, shell.sticky, allSpaces);
  const summaries = metasOf(state);
  const busy = busyTabs({
    helpers: shell.game.helpers(),
    terminals: terminals(),
    panes: allPanes,
    metas: summaries,
  });
  const view = chatView({
    space: markSpace(space, shell.held.waiting),
    panes: allPanes,
    files,
    claude,
    summaries,
    busy,
    expected: shell.expectedTab(),
    names: tabNames(shell),
    resolved: shell.sticky,
    home: home(),
    projects: (cwd) => shell.game.project(cwd),
    pending: shell.pending,
    sessions: shell.sessions,
    screens: shell.screens,
    states: shell.screenStates,
    reason: (address) => shell.composerReason(address),
  });
  const { terminal } = view;
  const waiting = terminal === null ? [] : waitingEntries(shell, terminal.address);
  return {
    ...view,
    ...(waiting.length > 0 && {
      terminal: { ...terminal, pending: [...terminal.pending, ...waiting] },
    }),
    chat: view.chatId,
    meta: state.summaries.get(view.chatId) ?? null,
  };
}

/** @param {PokeCode} shell */
export function crumbOf(shell, active) {
  const cwd = active.meta?.cwd;
  if (!cwd) return undefined;
  const project = shell.game.project(cwd);
  if (project === "") return undefined;
  return { project, branch: active.space?.branch ?? null };
}

/** @param {PokeCode} shell */
function tabNames(shell) {
  const tabs = spaces().flatMap((space) => space.tabs);
  return namesByTab({ names: shell.ui.names, tabs, panes: panes(), files: shell.game.files() });
}

/** @param {PokeCode} shell */
export function terminalNames(shell) {
  return namesByTerminal({ names: shell.ui.names, files: shell.game.files() });
}

/** @param {PokeCode} shell */
export function chatIds(shell) {
  const space = activeSpace();
  if (space === null || !shell.link) return [];
  const tabs = new Set(space.tabs.map((tab) => tab.id));
  return shell.link
    .summaries()
    .filter((chat) => tabs.has(chat.tab))
    .map((chat) => chat.chat);
}

/** @param {PokeCode} shell */
export function chatLeads(shell) {
  if (!shell.ready) return [];
  return modelChatLeads(shell.link.summaries(), spaces());
}

/** @param {PokeCode} shell */
export function leadIds(shell) {
  return new Set(chatLeads(shell).map((lead) => lead.address));
}
