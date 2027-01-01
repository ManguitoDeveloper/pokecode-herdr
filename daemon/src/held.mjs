import { randomUUID } from "node:crypto";
import { createAsks } from "./asks.mjs";
import { isSession, readHold, shapeProblem } from "./held-input.mjs";
import { OpError } from "./server.mjs";
import { createWindows } from "./windows.mjs";

const HELD_DEFAULTS = Object.freeze({
  holdMs: 570_000,
  graceMs: 60_000,
  max: 8,
  perSession: 4,
  quietMs: 45_000,
});

const CHAT_PREFIX = "term-";
const CLOSED_LIMIT = 500;
const PLAN_MODES = Object.freeze(["default"]);

const stable = (value) => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(",")}}`;
};

const DECISION_BY_EVENT = Object.freeze({
  PreToolUse: ({ behavior, updatedInput, message }) =>
    behavior === "allow"
      ? { permissionDecision: "allow", updatedInput }
      : { permissionDecision: "deny", permissionDecisionReason: message },
  PermissionRequest: ({ behavior, message }) => ({
    decision: behavior === "allow" ? { behavior } : { behavior, message },
  }),
});

const answeredWith = (event, result) => ({
  outcome: "answered",
  output: { hookSpecificOutput: { hookEventName: event, ...DECISION_BY_EVENT[event](result) } },
});

const chatOf = ({ session }) => `${CHAT_PREFIX}${session}`;

const handedBack = (why) => ({ outcome: "terminal", why });

const hasPick = ({ response, answers }) =>
  Boolean(response) || Object.keys(answers ?? {}).length > 0;

const ANSWER_CHECK_BY_KIND = Object.freeze({
  question: (reply) => reply.decision !== "submit" || hasPick(reply),
  plan: (reply) => reply.mode === undefined || PLAN_MODES.includes(reply.mode),
  permission: (reply) => reply.decision !== "always",
});

const byOf = ({ why, by }, conn) => (why ? {} : { by: by === conn ? "you" : "other" });

const extrasOf = (kind) => (kind === "plan" ? { modes: PLAN_MODES } : {});

/** @param {{ record?: (code: string, state: string, session?: string) => void, holdMs?: number, graceMs?: number, max?: number, perSession?: number, quietMs?: number }} [options] */
export function createHeld(options = {}) {
  const settings = { ...HELD_DEFAULTS, ...options };
  const { record = () => {}, holdMs, max, perSession, graceMs, quietMs } = settings;
  const live = new Map();
  const closed = new Map();
  const windows = createWindows({ graceMs, quietMs });
  let recheck;
  let stopped = false;

  function onAsk(chat, ask) {
    const entry = live.get(ask.id);
    const { session, pane, tab } = entry.hold;
    const extras = extrasOf(ask.kind);
    entry.ask = { ...ask, origin: "terminal", session, pane, tab, ...extras };
    const told = entry.conn.send({
      ev: "held",
      req: entry.hold.req,
      chat,
      ask: ask.id,
      ms: holdMs,
    });
    if (!told) release(entry, "gone");
    const card = cardOf(entry);
    windows.each((conn) => {
      if (live.has(ask.id)) conn.send(card);
    });
  }

  function onAsked(chat, id) {
    const entry = live.get(id);
    live.delete(id);
    clearTimeout(entry.timer);
    const why = entry.why ?? "answered";
    closed.set(id, why);
    if (closed.size > CLOSED_LIMIT) closed.delete(closed.keys().next().value);
    record(entry.why ?? "ok", entry.why ? "terminal" : "working", entry.hold.session);
    windows.each((conn) => conn.send({ ev: "asked", chat, id, why, ...byOf(entry, conn) }));
  }

  const asks = createAsks({ onAsk, onAsked });
  const cardOf = (entry) => ({ ev: "ask", chat: chatOf(entry.hold), ask: entry.ask });

  function release(entry, why) {
    entry.why = why;
    entry.abort.abort();
  }

  /** @param {string} why @param {(entry: any) => boolean} [matches] */
  function releaseWhere(why, matches = () => true) {
    for (const entry of [...live.values()]) if (matches(entry)) release(entry, why);
  }

  function review() {
    clearTimeout(recheck);
    releaseWhere("shown", (entry) => windows.shows(entry.hold));
    const { why, ms } = windows.look();
    if (why !== null) return releaseWhere(why);
    if (ms !== Infinity) recheck = setTimeout(review, ms).unref();
  }

  const crowded = (session) =>
    live.size >= max ||
    [...live.values()].filter((entry) => entry.hold.session === session).length >= perSession;

  function refusal(hold) {
    if (stopped) return "stopping";
    if (windows.shows(hold)) return "shown";
    if (crowded(hold.session)) return "full";
    return windows.look().why;
  }

  async function keep(conn, hold) {
    const id = randomUUID();
    const abort = new AbortController();
    const entry = { conn, hold, abort, why: null, by: null, ask: null, timer: null };
    live.set(id, entry);
    record("ok", "blocked", hold.session);
    entry.timer = setTimeout(() => release(entry, "timeout"), holdMs).unref();
    const options = { toolUseID: id, signal: abort.signal };
    const reply = asks.request(chatOf(hold), hold.tool, hold.input, options);
    review();
    const result = await reply;
    return entry.why ? handedBack(entry.why) : answeredWith(hold.event, result);
  }

  async function take(conn, message) {
    const read = conn.transport === "tcp" ? readHold(message) : { why: "ignored" };
    const why = read.why ?? refusal(read.hold);
    if (why === null) return keep(conn, read.hold);
    record(why, "none", isSession(message.session) ? message.session : undefined);
    return handedBack(why);
  }

  function presence(conn, message) {
    if (conn.transport === "files") return {};
    const joined = windows.declare(conn, message);
    review();
    if (!joined) return {};
    for (const entry of live.values()) conn.send(cardOf(entry));
    return {};
  }

  function answer(conn, message) {
    if (!message.chat.startsWith(CHAT_PREFIX)) return null;
    const entry = live.get(message.ask);
    if (windows.has(conn) === false || entry?.conn === conn)
      throw new OpError("bad_args", "only a PokeCode window may answer");
    if (!entry) return { delivered: false, why: closed.get(message.ask) ?? "unknown" };
    if (!ANSWER_CHECK_BY_KIND[entry.ask.kind](message))
      throw new OpError("bad_args", "this answer cannot be given to a terminal");
    entry.by = conn;
    const problem = asks.answer(message.chat, message);
    if (problem) throw new OpError(problem.code, problem.message);
    return { delivered: true };
  }

  function withdraw({ session, tool, input }) {
    const mine = [...live.values()].filter((entry) => entry.hold.session === session);
    const sameTool = (entry) => !tool || entry.hold.tool === tool;
    const permissions = () =>
      mine.filter((entry) => entry.ask.kind === "permission" && sameTool(entry));
    const sameCall = () => {
      if (shapeProblem(input, tool) !== null) return [];
      const call = stable(input);
      return mine
        .filter((entry) => entry.hold.tool === tool && stable(entry.hold.input) === call)
        .slice(0, 1);
    };
    const gone = input === undefined ? permissions() : sameCall();
    for (const entry of gone) release(entry, "withdrawn");
    return { withdrawn: gone.length };
  }

  function drop(conn) {
    const known = windows.drop(conn);
    releaseWhere("gone", (entry) => entry.conn === conn);
    if (known) review();
  }

  function stop() {
    stopped = true;
    clearTimeout(recheck);
    releaseWhere("stopping");
  }

  return { take, presence, answer, withdraw, drop, stop };
}
