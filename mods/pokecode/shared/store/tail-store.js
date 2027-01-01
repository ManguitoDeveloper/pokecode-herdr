import { transcriptSession } from "../lib/sessions/chat-names.js";
import { STALE_AFTER_MS } from "../utils/last-seen.js";
import { safely } from "../lib/io/safely.js";
import { clearNotice, isTailKey, quietTail, topicOf } from "./chat-state.js";
import { rearmDelay } from "./tail-rearm.js";

const SLOTS = 4;
const KEEP = 12;
export const STICKY_MS = 2000;
export const RETAIL_LIMIT = 3;
export const RETAIL_WINDOW_MS = 10000;
const TICK_MS = 1000;
const SESSION_FILE = /\.jsonl$/;

const STOPPED = /stopped following/i;
const UNREAD = /could not read the transcript/i;
const RETRY = new Set(["link_down", "timeout"]);
const GONE = Object.freeze({
  holds: 0,
  live: false,
  read: false,
  since: null,
  askedAt: 0,
  failure: null,
  blocked: false,
});
/** @type {(...args: any[]) => any} */
const noop = () => {};

function fresh(args, touched) {
  return {
    key: args.key,
    args,
    holds: 0,
    touched,
    active: false,
    live: false,
    read: false,
    since: null,
    askedAt: 0,
    failure: null,
    blocked: false,
    blockId: 0,
    rearms: 0,
    stops: [],
  };
}

export function createTailStore({
  request,
  state,
  wake,
  now = Date.now,
  sleep = null,
  slots = SLOTS,
  keep = KEEP,
}) {
  const known = new Map();
  const seen = new Map();
  let shown = null;
  let clock = 0;
  let linked = true;

  function stamp() {
    clock += 1;
    return clock;
  }

  function later(topics) {
    if (sleep === null) return;
    Promise.resolve(sleep(STALE_AFTER_MS)).then(() => wake(topics), noop);
  }

  function block(entry) {
    entry.blocked = true;
    entry.blockId += 1;
    arm(entry);
  }

  function arm(entry) {
    if (sleep === null) return;
    const id = entry.blockId;
    const delay = rearmDelay(entry.rearms);
    entry.rearms += 1;
    Promise.resolve(sleep(delay)).then(() => rearm(entry, id), noop);
  }

  function rearm(entry, id) {
    if (!entry.blocked || entry.blockId !== id) return;
    if (!linked) return;
    entry.blocked = false;
    entry.stops = [];
    wake([topicOf(entry.key)]);
    reconcile();
  }

  function lose(entry) {
    entry.active = false;
    entry.read = false;
    if (!entry.live && entry.since !== null) return;
    entry.live = false;
    entry.since = now();
    later([topicOf(entry.key)]);
  }

  function remember(args) {
    const found = known.get(args.key);
    if (found === undefined) {
      const entry = fresh(args, stamp());
      known.set(args.key, entry);
      return entry;
    }
    if (found.args.path !== args.path && found.blocked) found.blocked = false;
    found.args = args;
    return found;
  }

  function priority() {
    const rank = (entry) => {
      if (entry.key === shown) return 2;
      if (entry.holds > 0) return 1;
      return 0;
    };
    return [...known.values()].sort((a, b) => rank(b) - rank(a) || b.touched - a.touched);
  }

  function ack(entry) {
    if (!entry.active) return;
    entry.live = true;
    entry.since = null;
    entry.failure = null;
    wake([topicOf(entry.key), ...clearNotice(state, entry.key)]);
  }

  function fail(entry, error) {
    if (!entry.active) return;
    lose(entry);
    entry.failure = error;
    block(entry);
    wake([topicOf(entry.key)]);
  }

  function begin(entry) {
    entry.active = true;
    entry.read = false;
    entry.askedAt = now();
    Promise.resolve(request("tail", entry.args)).then(
      () => ack(entry),
      (error) => fail(entry, error)
    );
  }

  function untail(entry) {
    lose(entry);
    Promise.resolve(request("untail", { key: entry.key })).catch(noop);
    quietTail(state, entry.key);
    wake([topicOf(entry.key)]);
  }

  function trim() {
    const loose = [...known.values()]
      .filter(
        (entry) =>
          !entry.active && entry.holds === 0 && entry.key !== shown && entry.touched !== clock
      )
      .sort((a, b) => a.touched - b.touched);
    for (const entry of loose) {
      if (known.size <= keep) return;
      known.delete(entry.key);
      state.tails.delete(entry.key);
    }
  }

  function reconcile() {
    const wanted = priority()
      .filter((entry) => !entry.blocked)
      .slice(0, slots);
    const kept = new Set(wanted.map((entry) => entry.key));
    for (const entry of known.values()) {
      if (entry.active && !kept.has(entry.key)) untail(entry);
    }
    for (const entry of wanted) {
      if (!entry.active) begin(entry);
    }
    trim();
  }

  function show(args, address = null) {
    if (args === null || args === undefined) {
      if (shown === null) return;
      shown = null;
      reconcile();
      return;
    }
    const entry = remember(args);
    if (typeof address === "string") seen.set(address, { key: args.key, at: now() });
    if (shown === args.key) {
      if (!entry.active && !entry.blocked) reconcile();
      return;
    }
    shown = args.key;
    entry.touched = stamp();
    entry.blocked = false;
    entry.rearms = 0;
    reconcile();
  }

  function hold(args) {
    const entry = remember(args);
    entry.holds += 1;
    entry.touched = stamp();
    entry.blocked = false;
    entry.rearms = 0;
    reconcile();
  }

  function unhold(key) {
    const entry = known.get(key);
    if (entry === undefined || entry.holds === 0) return;
    entry.holds -= 1;
    reconcile();
  }

  function arrived(entry) {
    if (!entry.active) return;
    entry.read = true;
    wake([topicOf(entry.key)]);
  }

  function unreadable(entry) {
    lose(entry);
    block(entry);
    wake([topicOf(entry.key)]);
  }

  function stopped(entry, message) {
    if (UNREAD.test(String(message.text ?? ""))) return unreadable(entry);
    if (!STOPPED.test(String(message.text ?? ""))) return;
    lose(entry);
    if (entry.key !== shown) return;
    const at = now();
    entry.stops = entry.stops.filter((when) => at - when < RETAIL_WINDOW_MS);
    if (entry.stops.length >= RETAIL_LIMIT) {
      block(entry);
      wake([topicOf(entry.key)]);
      return;
    }
    entry.stops.push(at);
    entry.blocked = false;
    reconcile();
  }

  function observe(message) {
    if (typeof message?.chat !== "string" || !isTailKey(message.chat)) return;
    const entry = known.get(message.chat);
    if (entry === undefined) return;
    if (message.ev === "snapshot") arrived(entry);
    if (message.ev === "notice") stopped(entry, message);
  }

  function linkDown() {
    linked = false;
    const topics = [];
    for (const entry of known.values()) {
      if (!entry.active) continue;
      lose(entry);
      topics.push(topicOf(entry.key));
    }
    wake(topics);
  }

  function retry() {
    const topics = [];
    for (const entry of known.values()) {
      if (!entry.blocked) continue;
      entry.blocked = false;
      entry.rearms = 0;
      entry.stops = [];
      topics.push(topicOf(entry.key));
    }
    wake(topics);
    reconcile();
  }

  function replay() {
    linked = true;
    for (const entry of known.values()) {
      entry.active = false;
      if (entry.failure === null || RETRY.has(entry.failure.code)) entry.blocked = false;
      if (entry.blocked) arm(entry);
    }
    reconcile();
  }

  return {
    show,
    hold,
    release: unhold,
    observe,
    linkDown,
    replay,
    retry,
    more: (key, extra) => request("more", { chat: key, ...extra }),
    info: (key) => known.get(key) ?? GONE,
    keyFor(address) {
      const hit = seen.get(address);
      if (hit === undefined || now() - hit.at > STICKY_MS) return null;
      return hit.key;
    },
    shownKey: () => shown,
    activeKeys: () => [...known.values()].filter((entry) => entry.active).map((entry) => entry.key),
  };
}

export function createTailFollow(
  cx,
  { role = "shown", onItems = noop, isRunning = () => false, tickMs = TICK_MS } = {}
) {
  let tail = null;

  function startTick(current) {
    if (tail !== current || tickMs === null || current.ticking) return;
    current.ticking = true;
    cx.spawn((task) => tick(current, task));
  }

  function ensureTick(current) {
    if (isRunning()) startTick(current);
  }

  async function follow(current, task) {
    for (let at = 0; tail === current;) {
      at = await current.link.next(topicOf(current.key), at);
      if (at === null || tail !== current) return;
      safely("tail", () => onItems(task));
      task.notify();
      safely("tail", () => ensureTick(current));
    }
  }

  async function tick(current, task) {
    do {
      await task.sleep(tickMs);
      if (tail === current && isRunning()) task.notify();
    } while (tail === current && isRunning());
    current.ticking = false;
  }

  function stop() {
    const current = tail;
    tail = null;
    if (current === null) return;
    if (role === "agent") current.link.tails.release(current.key);
    else current.link.tails.show(null);
  }

  function start(link, args, address = null) {
    if (tail !== null && tail.link === link && tail.key === args.key) {
      if (role === "shown") link.tails.show(args, address);
      return;
    }
    stop();
    const current = { link, key: args.key, ticking: false };
    tail = current;
    if (role === "agent") link.tails.hold(args);
    else link.tails.show(args, address);
    cx.spawn((task) => follow(current, task));
    startTick(current);
  }

  return {
    start,
    stop,
    active: () => tail !== null,
    key: () => tail?.key ?? null,
    failure: () => tail?.link.tails.info(tail.key).failure ?? null,
    more: (extra) => tail.link.tails.more(tail.key, extra),
  };
}

function sessionOf(ref) {
  const known = transcriptSession(ref.transcript);
  if (known !== null) return known;
  const name = (ref.transcript ?? "").split("/").pop();
  if (SESSION_FILE.test(name)) return name.replace(SESSION_FILE, "");
  return String(ref.key).replace(/^lead:/, "");
}

export function tailRef(ref, fallbackCwd) {
  const cwd = ref.cwd ?? fallbackCwd;
  if (ref.kind === "helper")
    return { ...ref, cwd, key: ref.key.startsWith("helper:") ? ref.key : `helper:${ref.key}` };
  return { ...ref, cwd, key: `lead:${sessionOf(ref)}` };
}
