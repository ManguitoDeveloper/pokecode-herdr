import { nameOf } from "../../../../shared/lib/sessions/chat-names.js";
import {
  busyLeads,
  markOf,
  mostUrgent,
  normalStatus,
} from "../../../../shared/ui/mascot/mascot.model.js";
import { spritePath } from "../../../../shared/assets/assets.js";
import { harnessOfRecord, mascotIdOf, harnessAt } from "../../../../shared/lib/harness/harness.js";
import { kindOfHelper } from "../../../../shared/lib/roster/teams.js";

export const AGENT_GROUPS = ["needs", "done", "working", "idle"];
const PINNED_GROUP = "pinned";
export const SECTION_ORDER = [PINNED_GROUP, ...AGENT_GROUPS];

const GROUP_LABELS = Object.freeze({
  pinned: "Pinned",
  needs: "Needs you",
  done: "Done",
  working: "Working",
  idle: "Idle",
});

export const STATUS_LOOK = Object.freeze({
  blocked: { word: "Blocked", tone: "red", strip: "red", fill: 1, dim: false },
  done: { word: "Done", tone: "blue", strip: "blue", fill: 1, dim: false },
  working: { word: "Working", tone: "amber", strip: "yellow", fill: 1, dim: false },
  idle: { word: "Idle", tone: "t3", strip: "green", fill: 0.3, dim: true },
});

const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
const GROUP_BY_RANK = { 4: "needs", 3: "done", 2: "working", 1: "idle" };
const STATUS_BY_RANK = { 4: "blocked", 3: "done", 2: "working", 1: "idle" };
const CHAT_STATUS = {
  starting: "working",
  idle: "idle",
  working: "working",
  blocked: "blocked",
  done: "done",
  error: "blocked",
  terminal: "idle",
};
const KID_STATUS = {
  error: "blocked",
  done: "idle",
  blocked: "blocked",
  working: "working",
  idle: "idle",
};
const HELPER_STATUS = { working: "working", blocked: "blocked", done: "idle", idle: "idle" };
const STALE_MS = 30 * 86400000;

const ACTION_IDS = {
  chat: ["open", "pin", "rename", "close"],
  terminal: ["open", "pin", "peek", "rename", "close", "watch"],
  kid: ["open", "peek", "close"],
  helper: ["open"],
};

const ACTION_LABELS = {
  open: "Open",
  pin: "Pin",
  unpin: "Unpin",
  peek: "Peek",
  rename: "Rename",
  close: "Close",
  watch: "Watch session",
};

const lookup = (table, key, fallback) => (Object.hasOwn(table, key) ? table[key] : fallback);

export function duration(ms) {
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export function cleanTitle(text) {
  return (text ?? "")
    .replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "")
    .replace(/^\[ [!.] \] /, "")
    .trim();
}

function looksLikePath(text) {
  return /^[~/]|^[A-Za-z]:\\/.test((text ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
}

function tellingTitle(agent, live) {
  if (!live) return false;
  if (live === agent.address || live === agent.program?.name) return false;
  if (looksLikePath(agent.title) || live.includes("@")) return false;
  return live.toLowerCase() !== agent.program?.key;
}

export function titleOf(agent, tab) {
  const live = cleanTitle(agent.title);
  const named = tab?.named === true && tab.name !== agent.program?.name;
  if (named) return tab.name;
  if (tellingTitle(agent, live)) return live;
  return tab?.name ?? agent.tab_name ?? agent.program?.name ?? agent.address;
}

export function tabIndex(spaces) {
  const index = new Map();
  for (const space of spaces ?? []) {
    for (const tab of space.tabs ?? [])
      index.set(tab.id, { tab, spaceId: space.id, spaceName: space.name });
  }
  return index;
}

export function trackChanges(changed, rows, now) {
  const next = { ...changed };
  let dirty = false;
  for (const row of rows) {
    const state = row.status === "done" ? "idle" : row.status;
    if (next[row.key]?.s === state) continue;
    next[row.key] = { s: state, at: now };
    dirty = true;
  }
  if (!dirty) return { changed, dirty };
  const listed = new Set(rows.map((row) => row.key));
  for (const [key, entry] of Object.entries(next)) {
    if (!listed.has(key) && now - entry.at > STALE_MS) delete next[key];
  }
  return { changed: next, dirty };
}

function mascotFace(harness) {
  return { kind: "mascot", path: null, species: null, mascot: mascotIdOf(harness) };
}

export function speciesFace(helper, kinds) {
  const kind = kindOfHelper(kinds ?? {}, helper.harness, helper.type) ?? null;
  if (kind?.id)
    return { kind: "species", path: spritePath(kind.id, "icon@half.png"), species: kind.id };
  return mascotFace(harnessOfRecord(helper));
}

function programFace(program, harness) {
  if (harness || !program?.icon) return mascotFace(harness);
  return { kind: "program", path: program.icon, tint: program.tint === true, species: null };
}

function baseRow(fields) {
  return {
    spaceId: null,
    pane: null,
    tab: null,
    terminal: null,
    chat: null,
    cwd: null,
    program: null,
    helper: null,
    harness: null,
    lead: null,
    pinned: false,
    unread: false,
    selected: false,
    watchable: false,
    children: [],
    counts: { total: 0, working: 0, top: null },
    seq: 0,
    depth: 0,
    lines: [],
    word: null,
    tool: null,
    at: null,
    clock: "",
    rank: 1,
    mark: normalStatus(fields.status),
    ...fields,
  };
}

function helperRow(helper, ctx) {
  return baseRow({
    key: `helper:${helper.key}`,
    kind: "helper",
    title: helper.text || helper.type || "Helper",
    space: "",
    status: lookup(HELPER_STATUS, helper.status, "idle"),
    face: speciesFace(helper, ctx.kinds),
    helper,
    harness: helper.harness ?? null,
    lead: helper.lead,
    terminal: helper.terminal ?? null,
    at: helper.started || null,
    clock: helper.time ?? "",
  });
}

function kidRow(kid, ctx, helper) {
  const listed = ctx.listed.get(kid.address);
  const face = helper
    ? speciesFace(helper, ctx.kinds)
    : programFace(kid.program, harnessAt(ctx.harnesses, kid));
  return baseRow({
    key: kid.address,
    kind: "kid",
    title: kid.name || kid.template || kid.program?.name || kid.address,
    space: "",
    status: lookup(KID_STATUS, listed?.status ?? kid.status, "idle"),
    face,
    terminal: kid.address,
    pane: listed?.pane ?? null,
    pinned: listed?.pinned === true,
    selected: listed?.focused === true,
    program: kid.program ?? null,
    helper: helper ?? null,
    harness: helper?.harness ?? harnessAt(ctx.harnesses, kid)?.id ?? null,
    seq: listed?.seq ?? 0,
  });
}

function liveKids(ctx, address) {
  return ctx.terminals.filter(
    (terminal) => terminal.parent === address && terminal.state === "live"
  );
}

function treeFrom(address, ctx, lead, seen) {
  const kids = liveKids(ctx, address);
  const claimed = new Set(kids.map((kid) => kid.address));
  const loose = ctx.helpers.filter(
    (helper) => helper.lead === address && !claimed.has(helper.terminal)
  );
  const members = [
    ...kids.map((kid) => ({
      row: kidRow(kid, ctx, ctx.byTerminal.get(kid.address)),
      nested: true,
    })),
    ...loose.map((helper) => ({ row: helperRow(helper, ctx), nested: false })),
  ];
  return members.flatMap(({ row, nested }, index) => {
    const last = index === members.length - 1;
    const mine = { ...row, depth: lead.length, lines: [...lead, last ? "└" : "├"] };
    if (!nested || seen.has(row.key)) return [mine];
    seen.add(row.key);
    return [mine, ...treeFrom(row.key, ctx, [...lead, last ? "" : "│"], seen)];
  });
}

function countsOf(children) {
  let working = 0;
  let top = null;
  for (const child of children) {
    if (child.status === "working") working += 1;
    if ((RANK[child.status] ?? 0) > (RANK[top] ?? 0)) top = child.status;
  }
  return { total: children.length, working, top };
}

function attach(row, ctx, stamps) {
  const children = treeFrom(row.key, ctx, [], new Set([row.key]));
  const at = stamps.explicit ?? ctx.changed[row.key]?.at ?? stamps.tab ?? null;
  const rank = Math.max(RANK[row.status] ?? 1, ...children.map((child) => RANK[child.status] ?? 1));
  const mark = markOf(row.status, ctx.busy.has(row.key));
  return {
    ...row,
    at,
    clock: at === null ? "" : duration(ctx.now - at),
    children,
    counts: countsOf(children),
    rank,
    mark,
  };
}

function folderName(path) {
  if (typeof path !== "string") return "";
  return path.replace(/\/+$/, "").split("/").pop();
}

function terminalRow(agent, ctx) {
  const harness = harnessAt(ctx.harnesses, agent);
  const entry = ctx.tabs.get(agent.tab);
  const tab = entry?.tab ?? null;
  const working = agent.status === "working";
  const autoTitle = titleOf(agent, tab);
  const row = baseRow({
    key: agent.address,
    kind: "terminal",
    title: nameOf(ctx.names, agent.address) ?? autoTitle,
    autoTitle,
    space: agent.space_name ?? entry?.spaceName ?? folderName(agent.cwd),
    spaceId: agent.space ?? entry?.spaceId ?? null,
    status: agent.status,
    face: programFace(agent.program, harness),
    harness: harness?.id ?? null,
    terminal: agent.address,
    pane: agent.pane,
    tab: agent.tab,
    pinned: agent.pinned === true,
    selected: agent.focused === true,
    watchable: Boolean(ctx.transcripts[agent.address]),
    program: agent.program ?? null,
    seq: agent.seq ?? 0,
  });
  return attach(row, ctx, {
    explicit: working ? (tab?.working_since ?? null) : null,
    tab: tab?.changed_at ?? null,
  });
}

function skipsChat(chat, agents) {
  if (chat.state !== "terminal") return false;
  return agents.some((agent) => agent.tab === chat.tab);
}

function chatRow(chat, ctx) {
  const id = chat.chat ?? chat.id;
  const entry = ctx.tabs.get(chat.tab);
  const status = mostUrgent(chat.state, entry?.tab?.status);
  const working = status === "working";
  const row = baseRow({
    key: `chat:${id}`,
    kind: "chat",
    title: chat.title || "New chat",
    space: entry?.spaceName ?? chat.space_name ?? folderName(chat.cwd),
    spaceId: entry?.spaceId ?? null,
    status,
    face: mascotFace(harnessOfRecord(chat)),
    harness: chat.harness ?? null,
    chat: id,
    tab: chat.tab ?? null,
    cwd: chat.cwd ?? null,
    pinned: chat.pinned === true,
    unread: Boolean(chat.unread),
    selected: ctx.activeChat === id,
    seq: chat.seq ?? 0,
    word: working ? (chat.working?.verb ?? null) : null,
    tool: working ? (chat.working?.tool ?? null) : null,
  });
  return attach(row, ctx, {
    explicit: working ? (chat.working?.since ?? null) : null,
    tab: entry?.tab?.changed_at ?? null,
  });
}

function contextOf(agents, options) {
  const helpers = options.helpers ?? [];
  return {
    tabs: options.tabs ?? new Map(),
    kinds: options.kinds ?? {},
    helpers,
    byTerminal: new Map(
      helpers.filter((helper) => helper.terminal).map((helper) => [helper.terminal, helper])
    ),
    terminals: options.terminals ?? [],
    changed: options.changed ?? {},
    transcripts: options.transcripts ?? {},
    harnesses: options.harnesses,
    names: options.names ?? {},
    activeChat: options.activeChat ?? null,
    busy: busyLeads(helpers, options.terminals),
    now: options.now ?? Date.now(),
    listed: new Map(agents.map((agent) => [agent.address, agent])),
  };
}

export function mergeAgents(agents, chats, options = {}) {
  const ctx = contextOf(agents, options);
  const nested = new Set(
    agents.flatMap((agent) =>
      treeFrom(agent.address, ctx, [], new Set([agent.address])).map((entry) => entry.key)
    )
  );
  const terminals = agents
    .filter((agent) => agent.pinned || !nested.has(agent.address))
    .map((agent) => terminalRow(agent, ctx));
  const sessions = (chats ?? [])
    .filter((chat) => Object.hasOwn(CHAT_STATUS, chat.state) && !skipsChat(chat, agents))
    .map((chat) => chatRow(chat, ctx));
  return [...terminals, ...sessions];
}

function newest(a, b) {
  return (b.at ?? 0) - (a.at ?? 0) || b.seq - a.seq;
}

export function groupAgents(rows) {
  const groups = Object.fromEntries(SECTION_ORDER.map((group) => [group, []]));
  for (const row of rows) {
    if (row.pinned) groups[PINNED_GROUP].push(row);
    else groups[lookup(GROUP_BY_RANK, row.rank, "idle")].push(row);
  }
  for (const group of SECTION_ORDER) groups[group].sort(newest);
  return groups;
}

export function sectionsOf(groups, folded = new Set()) {
  return SECTION_ORDER.filter((key) => groups[key]?.length > 0).map((key) => {
    const rows = groups[key];
    const top = STATUS_BY_RANK[Math.max(...rows.map((row) => row.rank))];
    return {
      key,
      label: GROUP_LABELS[key],
      count: rows.length,
      folded: folded.has(`group:${key}`),
      top,
      rows,
    };
  });
}

export function visibleRows(sections, folded = new Set()) {
  return sections
    .filter((section) => !section.folded)
    .flatMap((section) =>
      section.rows.flatMap((row) => (folded.has(row.key) ? [row] : [row, ...row.children]))
    );
}

export function agentOrder(sections) {
  return sections
    .flatMap((section) => section.rows.flatMap((row) => [row, ...row.children]))
    .filter((row) => row.terminal)
    .map((row) => row.terminal);
}

export function moveCursor(keys, current, delta) {
  if (keys.length === 0) return null;
  const at = keys.indexOf(current);
  if (at === -1) return keys[delta > 0 ? 0 : keys.length - 1];
  return keys[(at + delta + keys.length) % keys.length];
}

export function menuStep(index, count, delta) {
  if (count === 0) return 0;
  return (index + delta + count) % count;
}

const CURSOR_STEPS = new Map([
  ["up", -1],
  ["down", 1],
]);

export function agentKey({ keys, cursor, menu }, event) {
  const delta = CURSOR_STEPS.get(event.keystroke);
  if (menu !== null) {
    if (delta !== undefined)
      return { cursor, menuIndex: menuStep(menu.index, menu.count, delta), action: null };
    if (event.keystroke === "enter") return { cursor, menuIndex: menu.index, action: "run" };
    if (event.keystroke === "escape") return { cursor, menuIndex: menu.index, action: "close" };
    return null;
  }
  if (delta !== undefined)
    return { cursor: moveCursor(keys, cursor, delta), menuIndex: 0, action: null };
  const actions = { enter: "open", right: "menu", escape: "leave" };
  if (!Object.hasOwn(actions, event.keystroke)) return null;
  return { cursor, menuIndex: 0, action: actions[event.keystroke] };
}

export function cursorRow(keys, cursor, selected) {
  if (cursor !== null && keys.includes(cursor)) return cursor;
  if (selected !== null && keys.includes(selected)) return selected;
  return keys[0] ?? null;
}

export function countAgents(rows) {
  const counts = { total: rows.length, needs: 0, done: 0, working: 0, idle: 0 };
  for (const row of rows) counts[lookup(GROUP_BY_RANK, row.rank, "idle")] += 1;
  return counts;
}

export function stateOf(rows, loading) {
  if (rows.length > 0) return "ready";
  if (loading) return "loading";
  return "empty";
}

/**
 * @param {{
 *   agents?: any[],
 *   chats?: any[],
 *   loading?: boolean,
 *   folded?: Set<string>,
 *   [option: string]: any,
 * }} [spec]
 */
export function buildAgentsModel({
  agents = [],
  chats = [],
  loading = false,
  folded = new Set(),
  ...options
} = {}) {
  const rows = mergeAgents(agents, chats, options);
  const groups = groupAgents(rows);
  const sections = sectionsOf(groups, folded);
  return {
    rows,
    groups,
    sections,
    order: agentOrder(sections),
    counts: countAgents(rows),
    state: stateOf(rows, loading),
  };
}

export function rowActions(row) {
  const ids = ACTION_IDS[row.kind].filter((id) => id !== "watch" || row.watchable);
  return ids.map((id) => {
    const shown = id === "pin" && row.pinned ? "unpin" : id;
    return { id, label: ACTION_LABELS[shown] };
  });
}

export function agentRef(row, transcripts = {}) {
  if (row.kind === "helper") {
    return {
      key: row.helper.key,
      kind: "helper",
      title: row.title,
      species: row.face.species,
      harness: row.helper.harness ?? null,
      lead: row.lead,
      transcript: row.helper.transcript ?? null,
      cwd: row.helper.cwd ?? null,
      description: row.helper.text ?? "",
      status: row.status,
      terminal: row.terminal,
    };
  }
  return {
    key: row.key,
    kind: "lead",
    title: row.title,
    autoTitle: row.autoTitle ?? row.title,
    species: null,
    harness: row.harness ?? null,
    lead: row.key,
    transcript: transcripts[row.terminal] ?? null,
    cwd: row.cwd,
    description: "",
    status: row.status,
    terminal: row.terminal,
  };
}

const herdr = (name, args) => ({ via: "herdr", name, args });
const link = (op, args) => ({ via: "link", op, args });
const page = (ref) => ({ via: "page", ref });
const showChat = (tab) => ({ via: "chat", tab });
const peek = (row) => [herdr("terminal.peek", { terminal: row.terminal })];

function enterSpace(row, ctx) {
  if (!row.spaceId || ctx.activeSpace === undefined || ctx.activeSpace === row.spaceId) return [];
  return [herdr("space.select", { id: row.spaceId })];
}

const OPEN_STEPS = {
  chat: (row, ctx) => {
    if (row.tab === null) return [link("open", { chat: row.chat, cwd: row.cwd })];
    if (row.status === "blocked") return [...enterSpace(row, ctx), showChat(row.tab)];
    return [...enterSpace(row, ctx), herdr("tab.select", { id: row.tab })];
  },
  terminal: (row, ctx) => [
    ...enterSpace(row, ctx),
    herdr("tab.select", { id: row.tab }),
    herdr("pane.focus", { pane: row.pane }),
  ],
  kid: (row) => {
    if (row.pane) return [herdr("pane.focus", { pane: row.pane })];
    return peek(row);
  },
  helper: (row, ctx) => [page(agentRef(row, ctx.transcripts))],
};

const CLOSE_STEPS = {
  chat: (row) => {
    const steps = [link("close", { chat: row.chat })];
    if (row.tab === null) return steps;
    return [...steps, herdr("tab.close", { id: row.tab })];
  },
  terminal: (row) => [herdr("pane.close", { pane: row.pane })],
  kid: (row) => [herdr("terminal.kill", { terminal: row.terminal })],
};

const STEPS_BY_ACTION = {
  open: OPEN_STEPS,
  pin: {
    chat: (row) => [link("pin", { chat: row.chat, pinned: !row.pinned })],
    terminal: (row) => [herdr("terminal.pin", { terminal: row.terminal, pinned: !row.pinned })],
  },
  peek: { terminal: peek, kid: peek },
  rename: {
    chat: (row) => [{ via: "rename", chat: row.chat, title: row.title }],
    terminal: (row) => [herdr("tab.rename", { id: row.tab })],
  },
  close: CLOSE_STEPS,
  watch: { terminal: (row, ctx) => [page(agentRef(row, ctx.transcripts))] },
};

export function actionSteps(action, row, ctx = {}) {
  const build = STEPS_BY_ACTION[action]?.[row.kind];
  if (!build) return [];
  return build(row, { transcripts: {}, ...ctx });
}
