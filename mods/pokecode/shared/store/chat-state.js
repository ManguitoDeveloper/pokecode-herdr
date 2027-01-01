import { isHeldKey, noteAsked, noteEnded } from "./held-cards.js";

export const RECENT_CHATS = 6;
const MAX_CHANGES = 50;
const MAX_HIDDEN = 100;
const DROPPED_TYPE = "unsupported";
const TAIL_KEY = /^(helper|lead):/;
const NEW_TURN_STATES = new Set(["starting", "working"]);

export const EMPTY_CHAT = Object.freeze({
  items: Object.freeze([]),
  asks: Object.freeze([]),
  meta: null,
  open: false,
  more: false,
  readOnly: false,
  activity: null,
  notice: null,
  suggestion: null,
  rev: 0,
});

export function createChatState() {
  return {
    chats: new Map(),
    tails: new Map(),
    summaries: new Map(),
    limits: null,
    quotas: new Map(),
    usage: null,
    hello: null,
    chatsPartial: false,
    notice: null,
    hidden: new Map(),
    recent: [],
    evicted: [],
    changes: [],
    ended: new Map(),
  };
}

export function isTailKey(key) {
  return TAIL_KEY.test(key);
}

export function topicOf(key) {
  if (isTailKey(key)) return `tail:${key}`;
  return `chat:${key}`;
}

function tableOf(state, key) {
  if (isTailKey(key)) return state.tails;
  return state.chats;
}

export function chatOf(state, key) {
  return tableOf(state, key).get(key) ?? EMPTY_CHAT;
}

export function summaryList(state) {
  return [...state.summaries.values()];
}

export function drainEvicted(state) {
  return state.evicted.splice(0);
}

export function drainChanges(state) {
  return state.changes.splice(0);
}

export function quietTail(state, key) {
  const entry = state.tails.get(key);
  if (entry) change(entry, { activity: null, notice: null });
}

function fieldsOf(event) {
  const fields = { ...event };
  delete fields.ev;
  return fields;
}

function ensure(state, key) {
  const table = tableOf(state, key);
  if (!table.has(key)) table.set(key, { ...EMPTY_CHAT, items: [], asks: [] });
  return table.get(key);
}

function change(entry, fields) {
  Object.assign(entry, fields);
  entry.rev += 1;
}

function evict(state, key) {
  const entry = state.chats.get(key);
  if (entry) change(entry, { items: [], open: false, more: false, suggestion: null });
  state.evicted.push(key);
  return topicOf(key);
}

function touchChat(state, id) {
  state.recent = [id, ...state.recent.filter((known) => known !== id)];
  return state.recent.splice(RECENT_CHATS).map((old) => evict(state, old));
}

function touch(state, key) {
  if (isTailKey(key)) return [];
  return touchChat(state, key);
}

function indexOfItem(items, id) {
  for (let at = items.length - 1; at >= 0; at -= 1) {
    if (items[at].id === id) return at;
  }
  return -1;
}

function recordChange(state, before, after) {
  const moved = before === null || before.state !== after.state || before.unread !== after.unread;
  if (!moved) return;
  state.changes.push({ chat: after.chat, before, after });
  if (state.changes.length > MAX_CHANGES) state.changes.shift();
}

const PASSING_FIELDS = Object.freeze(["lost", "background"]);

function loadSummaries(state, chats, { partial = false } = {}) {
  const known = new Set();
  const topics = ["status"];
  if (!partial) state.chatsPartial = false;
  for (const summary of chats) {
    const entry = ensure(state, summary.chat);
    const before = entry.meta;
    entry.meta = { ...summary };
    state.summaries.set(summary.chat, entry.meta);
    known.add(summary.chat);
    recordChange(state, before, entry.meta);
    topics.push(topicOf(summary.chat));
  }
  for (const id of state.summaries.keys()) {
    if (!partial && !known.has(id)) state.summaries.delete(id);
  }
  return topics;
}

function harnessesOf(list) {
  const known = Array.isArray(list) ? list.filter((entry) => typeof entry?.id === "string") : [];
  return {
    harnesses: known.map((entry) => entry.id),
    quotaHarnesses: known.filter((entry) => entry.quota === true).map((entry) => entry.id),
    modelHarnesses: known.filter((entry) => entry.models === true).map((entry) => entry.id),
    chatHarnesses: known.filter((entry) => entry.chats === true).map((entry) => entry.id),
  };
}

function applyHello(state, event) {
  state.hello = {
    v: event.v,
    daemon: event.daemon,
    sdk: event.sdk,
    claude: event.claude,
    account: event.account,
    ...harnessesOf(event.harnesses),
  };
  if (event.limits) state.limits = event.limits;
  else if (state.limits?.account !== event.account?.id) state.limits = null;
  for (const entry of state.chats.values()) change(entry, { asks: [] });
  const partial = event.moreChats === true;
  return [...loadSummaries(state, event.chats ?? [], { partial }), "limits"];
}

function applyStatus(state, event) {
  const fields = fieldsOf(event);
  if (isTailKey(fields.chat)) return [];
  const entry = ensure(state, fields.chat);
  const before = entry.meta;
  entry.meta = { ...before, ...fields };
  for (const field of PASSING_FIELDS) if (!(field in fields)) delete entry.meta[field];
  entry.rev += 1;
  if (NEW_TURN_STATES.has(fields.state)) entry.suggestion = null;
  state.summaries.set(fields.chat, entry.meta);
  recordChange(state, before, entry.meta);
  return ["status", topicOf(fields.chat)];
}

export function noteBound(state, { chat, tab }) {
  const entry = state.chats.get(chat);
  if (!entry?.meta) return [];
  entry.meta = { ...entry.meta, tab };
  entry.rev += 1;
  state.summaries.set(chat, entry.meta);
  return ["status", topicOf(chat)];
}

function noteHidden(state, kind) {
  if (state.hidden.has(kind)) {
    state.hidden.set(kind, state.hidden.get(kind) + 1);
    return;
  }
  if (state.hidden.size < MAX_HIDDEN) state.hidden.set(kind, 1);
}

function drawable(state, items) {
  return items.filter((item) => {
    if (item?.type !== DROPPED_TYPE) return true;
    noteHidden(state, String(item.lineType ?? DROPPED_TYPE));
    return false;
  });
}

function applySnapshot(state, event) {
  const entry = ensure(state, event.chat);
  change(entry, {
    items: drawable(state, event.items),
    more: event.more,
    readOnly: event.readOnly === true,
    open: true,
  });
  return [topicOf(event.chat), ...touch(state, event.chat)];
}

function applyPage(state, event) {
  const entry = ensure(state, event.chat);
  const known = new Set(entry.items.map((item) => item.id));
  const older = drawable(state, event.items).filter((item) => !known.has(item.id));
  change(entry, { items: [...older, ...entry.items], more: event.more });
  return [topicOf(event.chat)];
}

function withoutQueued(items, user) {
  const same = (item) =>
    item.cut === true ? user.text?.startsWith(item.text.slice(0, -1)) : item.text === user.text;
  const at = items.findIndex((item) => item.type === "queued" && same(item));
  if (at === -1 || user.type !== "user") return;
  items.splice(at, 1);
}

function queuedStart(items) {
  let start = items.length;
  while (start > 0 && items[start - 1].type === "queued") start -= 1;
  return start;
}

function applyItem(state, event) {
  if (drawable(state, [event.item]).length === 0) return [];
  const entry = ensure(state, event.chat);
  const at = indexOfItem(entry.items, event.item.id);
  if (at !== -1) entry.items[at] = event.item;
  else if (event.item.type === "queued") entry.items.push(event.item);
  else entry.items.splice(queuedStart(entry.items), 0, event.item);
  withoutQueued(entry.items, event.item);
  if (event.item.type === "user") entry.suggestion = null;
  entry.rev += 1;
  return [topicOf(event.chat), ...touch(state, event.chat)];
}

function applyQueue(state, event) {
  if (!Array.isArray(event.queued)) return [];
  const entry = ensure(state, event.chat);
  const live = entry.items.filter((row) => row.type !== "queued");
  change(entry, { items: [...live, ...event.queued] });
  return [topicOf(event.chat)];
}

function applyPatch(state, event) {
  const entry = chatOf(state, event.chat);
  const at = indexOfItem(entry.items, event.id);
  if (at === -1) return [];
  if (event.fields?.removed === true) entry.items.splice(at, 1);
  else entry.items[at] = { ...entry.items[at], ...event.fields };
  entry.rev += 1;
  return [topicOf(event.chat)];
}

function applyDelta(state, event) {
  const entry = chatOf(state, event.chat);
  const at = indexOfItem(entry.items, event.id);
  if (at === -1 || typeof entry.items[at].md !== "string") return [];
  entry.items[at] = { ...entry.items[at], md: entry.items[at].md + event.text };
  entry.rev += 1;
  return [topicOf(event.chat)];
}

function applyAsk(state, event) {
  const entry = ensure(state, event.chat);
  const asks = entry.asks.filter((ask) => ask.id !== event.ask.id);
  change(entry, { asks: [...asks, event.ask] });
  const held = isHeldKey(event.chat) ? noteAsked(state, event.chat) : [];
  return [topicOf(event.chat), ...held];
}

function applyAsked(state, event) {
  const entry = chatOf(state, event.chat);
  const gone = entry.asks.find((ask) => ask.id === event.id);
  if (gone === undefined) return [];
  change(entry, { asks: entry.asks.filter((ask) => ask.id !== event.id) });
  const held = isHeldKey(event.chat) ? noteEnded(state, event.chat, gone, event) : [];
  return [topicOf(event.chat), ...held];
}

function applyActivity(state, event) {
  change(ensure(state, event.chat), { activity: event.activity });
  return [topicOf(event.chat)];
}

function applyNotice(state, event) {
  if (event.level === "debug" && typeof event.unknownKind === "string") {
    if (!state.hidden.has(event.unknownKind)) noteHidden(state, event.unknownKind);
    return ["status"];
  }
  const notice = { level: event.level, text: event.text };
  if (typeof event.kind === "string") notice.kind = event.kind;
  if (event.chat === undefined) {
    state.notice = notice;
    return ["status"];
  }
  change(ensure(state, event.chat), { notice });
  return [topicOf(event.chat)];
}

function applySuggest(state, event) {
  if (isTailKey(event.chat)) return [];
  const text = event.text.trim();
  change(ensure(state, event.chat), { suggestion: text || null });
  return [topicOf(event.chat)];
}

function applyReply(state, event) {
  const topics = [];
  if (Array.isArray(event.chats)) {
    const partial = event.moreChats === true || event.paged === true;
    topics.push(...loadSummaries(state, event.chats, { partial }));
  }
  if (Array.isArray(event.days)) {
    state.usage = {
      days: event.days,
      chats: event.chats ?? {},
      indexing: event.indexing ?? null,
      at: event.at ?? state.usage?.at ?? 0,
    };
    topics.push("usage");
  }
  if (event.limits && typeof event.limits === "object") {
    state.limits = event.limits;
    topics.push("limits");
  }
  return topics;
}

const isWindow = (window) =>
  typeof window?.key === "string" &&
  typeof window.label === "string" &&
  Number.isFinite(window.pct);

function applyQuota(state, event) {
  if (typeof event.harness !== "string" || !Array.isArray(event.windows)) return [];
  const windows = event.windows
    .filter(isWindow)
    .map(({ key, label, pct, resetsAt }) => ({ key, label, pct, resetsAt }));
  const { status, at, asOf } = event;
  state.quotas.set(event.harness, { windows, status, at, asOf });
  return ["limits"];
}

const HANDLERS = {
  hello: applyHello,
  ok: applyReply,
  status: applyStatus,
  snapshot: applySnapshot,
  page: applyPage,
  item: applyItem,
  patch: applyPatch,
  queue: applyQueue,
  delta: applyDelta,
  ask: applyAsk,
  asked: applyAsked,
  activity: applyActivity,
  suggest: applySuggest,
  notice: applyNotice,
  quota: applyQuota,
  account(state, event) {
    state.hello = { ...state.hello, account: event.account };
    if (state.limits?.account !== event.account?.id) state.limits = null;
    return ["limits"];
  },
  limits(state, event) {
    state.limits = fieldsOf(event);
    return ["limits"];
  },
  usage(state, event) {
    state.usage = fieldsOf(event);
    return ["usage"];
  },
};

export function applyEvent(state, event) {
  const handler = HANDLERS[event?.ev];
  if (!handler) return [];
  return [...new Set(handler(state, event))];
}

export function removeItem(state, key, id) {
  const entry = chatOf(state, key);
  const at = indexOfItem(entry.items, id);
  if (at === -1) return [];
  entry.items.splice(at, 1);
  entry.rev += 1;
  return [topicOf(key)];
}

export function clearNotice(state, key) {
  const entry = chatOf(state, key);
  if (entry.notice === null) return [];
  change(entry, { notice: null });
  return [topicOf(key)];
}

export function clearSuggestion(state, key) {
  const entry = chatOf(state, key);
  if (entry.suggestion === null) return [];
  change(entry, { suggestion: null });
  return [topicOf(key)];
}
