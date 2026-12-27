import { spaceFolder } from "../../../../shared/utils/space-folder.js";

export const SPACE_PALETTE = Object.freeze(["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"]);

export const SPACE_COLOR_TOKENS = Object.freeze({
  ansi6: "mint",
  ansi3: "krab",
  ansi4: "blue",
  ansi5: "cyan",
  ansi2: "tierGreen",
  ansi1: "red",
});

const STATUS_RANK = Object.freeze({ blocked: 4, done: 3, working: 2, idle: 1 });

const CHAT_STATUS = Object.freeze({
  blocked: "blocked",
  done: "done",
  working: "working",
  starting: "working",
});

const STATUS_DOT = Object.freeze({
  blocked: { token: "red", pulse: false },
  done: { token: "blue", pulse: false },
  working: { token: "amber", pulse: true },
});

export const IDLE_DRAG = Object.freeze({ pressed: null, over: null });

export function paletteName(id) {
  let sum = 0;
  for (const char of String(id)) sum += char.codePointAt(0);
  return SPACE_PALETTE[sum % SPACE_PALETTE.length];
}

export function colorOf(id, stored) {
  if (typeof stored === "string" && stored.startsWith("#")) return stored;
  if (typeof stored === "string" && Object.hasOwn(SPACE_COLOR_TOKENS, stored)) return stored;
  return paletteName(id);
}

export function tileFill(color, table) {
  if (color.startsWith("#")) return color;
  return table[SPACE_COLOR_TOKENS[color]] ?? table.blue;
}

export function letterOf(name) {
  return [...String(name)][0]?.toUpperCase() ?? "?";
}

export function whereKey(space, panes = []) {
  return JSON.stringify([space.machine ?? null, spaceFolder(space, panes)]);
}

export function mostUrgent(statuses) {
  let best = null;
  for (const status of statuses) {
    if (status && (STATUS_RANK[status] ?? 0) > (STATUS_RANK[best] ?? 0)) best = status;
  }
  return best;
}

export function chatStatus(chat) {
  return CHAT_STATUS[chat.state] ?? null;
}

export function statusDot(status) {
  return STATUS_DOT[status] ?? null;
}

export function countsBySpace(agents = [], chats = []) {
  const counts = {};
  for (const agent of agents) counts[agent.space] = (counts[agent.space] ?? 0) + 1;
  for (const chat of chats) {
    if (chat.state === "closed" || chat.space === undefined || chat.space === null) continue;
    counts[chat.space] = (counts[chat.space] ?? 0) + 1;
  }
  return counts;
}

export function buildSpaces(spaces, context = {}) {
  const {
    panes = [],
    git = {},
    colors = {},
    agents = [],
    chats = [],
    nest = (rows) => rows,
  } = context;
  const counts = countsBySpace(agents, chats);
  const rows = spaces.map((space, index) => {
    const own = chats.filter((chat) => chat.space === space.id).map(chatStatus);
    const key = whereKey(space, panes);
    return {
      id: space.id,
      index,
      name: space.name,
      letter: letterOf(space.name),
      color: colorOf(space.id, colors[space.id]),
      active: space.active === true,
      status: mostUrgent([space.status, ...own]),
      machine: space.machine ?? null,
      folder: space.folder,
      place: spaceFolder(space, panes),
      key,
      git: git[key],
      tree: null,
      count: counts[space.id] ?? 0,
    };
  });
  return nest(rows);
}

export function canDrop(rows, fromId, overId) {
  const source = rows.find((row) => row.id === fromId);
  const target = rows.find((row) => row.id === overId);
  if (!source || !target) return false;
  return source.machine === target.machine;
}

export function dropTarget(rows, fromId, overId) {
  if (fromId === overId || !canDrop(rows, fromId, overId)) return null;
  const target = rows.find((row) => row.id === overId);
  return { id: fromId, index: target.index + 1 };
}

export function reorderSpaces(order, from, to) {
  const source = order.indexOf(from);
  const target = order.indexOf(to);
  if (source < 0 || target < 0 || source === target) return order;
  const next = [...order];
  next.splice(source, 1);
  next.splice(target, 0, from);
  return next;
}

export function pressDrag(id) {
  return { pressed: id, over: id };
}

export function hoverDrag(state, rows, id) {
  if (state.pressed === null) return state;
  const over = canDrop(rows, state.pressed, id) ? id : null;
  if (over === state.over) return state;
  return { ...state, over };
}

export function releaseDrag(state, rows, id) {
  if (state.pressed === null) return { state: IDLE_DRAG, action: null };
  if (state.pressed === id) return { state: IDLE_DRAG, action: { type: "select", id } };
  const move = state.over === id ? dropTarget(rows, state.pressed, id) : null;
  if (!move) return { state: IDLE_DRAG, action: null };
  return { state: IDLE_DRAG, action: { type: "move", ...move } };
}

export function dropMark(state, rows, row) {
  if (state.pressed === null || state.pressed === row.id || state.over !== row.id) return null;
  const from = rows.find((candidate) => candidate.id === state.pressed);
  if (!from) return null;
  if (from.index < row.index) return "after";
  return "before";
}

export function placeKeys(spaces, panes) {
  return new Set(spaces.map((space) => whereKey(space, panes)));
}

export function localCommons(git) {
  const commons = Object.values(git)
    .filter((info) => info && info.on === null)
    .map((info) => info.common);
  return [...new Set(commons)];
}

function isDue(key, info, state, now) {
  if (!Object.hasOwn(state.checked, key)) return true;
  if (info && state.dirty.has(info.common)) return true;
  if (info && info.on === null && state.watched.has(info.common)) return false;
  return state.active && now - state.checked[key] > state.maxAge;
}

export function placesToCheck(spaces, panes, state, now) {
  const seen = new Set();
  const due = [];
  for (const space of spaces) {
    const key = whereKey(space, panes);
    const cwd = spaceFolder(space, panes);
    if (seen.has(key) || !cwd) continue;
    seen.add(key);
    if (state.folded.has(space.machine ?? null)) continue;
    if (isDue(key, state.git[key], state, now))
      due.push({ key, cwd, machine: space.machine ?? null });
  }
  return due;
}

export function rowIndexOf(entries, id) {
  return entries.findIndex((entry) => entry.id === id);
}

export function chunked(list, size) {
  const out = [];
  for (let at = 0; at < list.length; at += size) out.push(list.slice(at, at + size));
  return out;
}
