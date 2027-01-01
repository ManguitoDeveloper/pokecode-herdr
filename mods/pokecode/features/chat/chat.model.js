import { EMPTY_CHAT, chatOf, summaryList } from "../../shared/store/chat-state.js";
import { heldBy, identityKey } from "../../shared/lib/sessions/claude-tabs.js";
import { spaceFolder } from "../../shared/utils/space-folder.js";
import { mergePending, terminalKey, terminalMeta, terminalView } from "../terminal/utils/chat.js";
import { shellKey, shellView } from "../terminal/controllers/shell.js";
import { pickOption, pickOther, questionForm } from "./components/ask-cards.js";
import { chipsOf, programsByTab } from "./components/chips.js";
import { pageUi, pickedUi } from "./utils/ask-pages.js";
import { sheetUi, stagedUi, startIndex } from "./utils/ask-start.js";
import { ITEM_WINDOW, PAGE_LABELS, TURNS } from "./chat.constants.js";

export const EMPTY_VIEW = Object.freeze({
  space: null,
  chips: Object.freeze([]),
  chip: null,
  tab: null,
  kind: "none",
  identity: null,
  terminal: null,
  shell: null,
  chatId: null,
  composer: Object.freeze({ enabled: false, reason: null }),
  folder: "",
});

export function bodyKind({
  page,
  chip,
  meta,
  chat,
  connected,
  terminal = null,
  shell = null,
  items = chat.items,
  readable = true,
}) {
  if (page === "usage") return "usage";
  if (page === "progress") return "progress";
  if (page === "radio") return "radio";
  if (page === "agent") return "agent";
  if (chip === null) return "none";
  if (chip.kind === "terminal" && terminal === null && shell !== null) return "shell";
  if (chip.kind !== "chat" && terminal === null) return "terminal";
  if (chip.kind !== "chat" && terminal.ref === null && items.length === 0)
    return terminal.unidentified === true ? "unidentified" : (terminal.start ?? "waiting");
  if (chip.kind === "chat" && meta?.state === "terminal") return "moved";
  if (!connected && items.length === 0) return "disconnected";
  if (!readable && items.length === 0) return "unreadable";
  if (!chat.open && terminal?.ref !== null) return "loading";
  if (items.length === 0) return "empty";
  return "transcript";
}

function kindOf({ chip, terminal, shell }) {
  if (chip === null) return "none";
  if (chip.kind === "chat") return "engine";
  if (terminal !== null) return "claude";
  if (shell !== null) return "shell";
  return "none";
}

function startedIn(terminal, records) {
  const record = records.get(terminal?.address);
  return record?.cwd && !record.harness ? { ...terminal, startCwd: record.cwd } : terminal;
}

export function chatView({
  space,
  panes,
  files,
  claude,
  summaries,
  busy,
  expected,
  names,
  resolved,
  home,
  projects,
  pending,
  sessions,
  screens,
  states,
  reason,
}) {
  const claudeTabs = new Map(
    [...resolved].map(([tab, { identity }]) => [
      tab,
      identity.harness ?? files.get(identity.address)?.harness,
    ])
  );
  const chips =
    space === null
      ? []
      : chipsOf(space.tabs, summaries, programsByTab(panes), expected, names, busy, claudeTabs);
  const chip = chips.find((entry) => entry.active) ?? null;
  const identity = chip === null ? null : (resolved.get(chip.tab)?.identity ?? null);
  const tab = space?.tabs.find((entry) => entry.id === chip?.tab);
  const shownTerminal = terminalView({
    identity,
    chip,
    panes,
    files,
    home,
    projects,
    branch: space?.branch ?? null,
    pending,
    sessions,
    since: tab?.working_since ?? null,
    screens,
    states,
    scanned: claude.scanned,
  });
  const terminal = startedIn(shownTerminal, claude.files);
  const shell = shellView({ chip, terminal, panes, files, claude: heldBy(resolved, claude) });
  const refusal = terminal === null ? null : reason(terminal.address);
  return {
    space,
    folder: spaceFolder(space, panes),
    chips,
    chip,
    tab: chip?.tab ?? null,
    kind: kindOf({ chip, terminal, shell }),
    identity: terminal === null ? null : identity,
    terminal,
    shell,
    chatId: chip?.chat ?? null,
    composer: {
      enabled: chip?.kind === "chat" || (terminal !== null && refusal === null),
      reason: refusal,
    },
  };
}

export function viewKey(view) {
  return [
    view.tab,
    view.space?.id ?? null,
    view.folder,
    view.kind,
    view.chips,
    identityKey(view.identity),
    terminalKey(view.terminal, view.composer.reason),
    shellKey(view.shell),
    view.composer.enabled,
  ];
}

function entryOf(state, chatId, tailKey) {
  if (tailKey !== null) return chatOf(state, tailKey);
  return state.chats.get(chatId) ?? EMPTY_CHAT;
}

function tailKeyOf(terminal, tails) {
  if (terminal === null) return null;
  if (terminal.ref !== null) return terminal.ref.key;
  const sticky = tails?.keyFor(terminal.address) ?? null;
  if (sticky === null) return null;
  const session = terminal.identity?.session ?? null;
  if (session !== null && sticky !== `lead:${session}`) return null;
  return sticky;
}

export function shownOf({ view, state, connected, tails = null }) {
  const { chatId, terminal } = view;
  const tailKey = tailKeyOf(terminal, tails);
  const chat = entryOf(state, chatId, tailKey);
  const items = terminal === null ? chat.items : mergePending(chat.items, terminal.pending);
  const meta =
    terminal === null
      ? (state.summaries.get(chatId) ?? null)
      : terminalMeta({
          status: terminal.status,
          since: terminal.since,
          activity: chat.activity,
          session: terminal.session,
        });
  return { chatId, tailKey, uiKey: chatId ?? tailKey, chat, items, meta, connected };
}

export function pageTitle(page, agent, topic = null) {
  if (page === "agent" && agent?.title) return `${PAGE_LABELS.agent} · ${agent.title}`;
  if (page === "progress" && topic) return `${PAGE_LABELS.progress} · ${topic}`;
  return PAGE_LABELS[page] ?? PAGE_LABELS.chat;
}

export function pageDetail(page, agent, topic = null) {
  if (page === "agent" && agent?.title) return `${PAGE_LABELS.agent} · ${agent.title}`;
  if (page === "progress" && topic) return topic;
  return "";
}

export function metasOf(state) {
  return summaryList(state);
}

export function statusKind(connected, meta) {
  if (!connected) return "down";
  return { blocked: "blocked", working: "working", starting: "working" }[meta?.state] ?? null;
}

let turns = 0;

export function freshAskUi(ask) {
  return {
    id: ask?.id ?? null,
    index: startIndex(ask),
    stage: "choose",
    form: null,
    page: 0,
    at: Date.now(),
    deferred: false,
    away: false,
    moved: 0,
    burst: 0,
    n: null,
    ...(ask?.held && { sheet: 0, seen: 0, held: null, turn: (turns += 1) }),
  };
}

export function askStep(ui, ask, action) {
  const none = { ui, send: null, engine: null, terminal: null };
  if (action.type === "answer") return { ...none, send: action.payload };
  if (action.type === "engine") return { ...none, engine: action.key };
  if (action.type === "terminal")
    return { ...none, ui: { ...ui, stage: "choose", index: 0, n: null }, terminal: action.payload };
  if (action.type === "stage") return { ...none, ui: stagedUi(ui, ask, action) };
  if (action.type === "sheet")
    return { ...none, ui: { ...sheetUi(ui, action.to), turn: (turns += 1) } };
  if (action.type === "page") return { ...none, ui: pageUi(ui, ask, action.to) };
  const form = ui.form ?? questionForm(ask);
  if (action.type === "pick")
    return { ...none, ui: pickedUi(ui, ask, pickOption(form, ask, action.q, action.o), action) };
  if (action.type === "other")
    return { ...none, ui: pickedUi(ui, ask, pickOther(form, ask, action.q), action) };
  return none;
}

export function freshUi(key) {
  return {
    key,
    turns: TURNS,
    cap: ITEM_WINDOW,
    floorId: null,
    stuck: true,
    away: 0,
    seenId: null,
    lastId: null,
    seenSent: false,
    settled: false,
    pass: 0,
    heights: new Map(),
    head: 0,
    viewHeight: 0,
    content: null,
    scrollTop: 0,
    armed: true,
    loadedHeight: 0,
    loadedAt: 0,
    anchor: null,
    askedBefore: null,
    waiting: false,
    mediaSig: null,
    selection: null,
    held: false,
    selecting: false,
  };
}
