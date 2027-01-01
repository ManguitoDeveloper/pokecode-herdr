import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { createAsks } from "./asks.mjs";
import { backgroundOf, createBackground } from "./background.mjs";
import { CHILD_EXIT_MS, createChild, settleWithin } from "./claude-child.mjs";
import { TEXT_LIMITS, capTitle } from "./chatlist.mjs";
import { createClaims, sameSession } from "./claims.mjs";
import { EngineError } from "./engine-error.mjs";
import { checkAccount, checkApiKeySource, sessionEnv, trustNeeded } from "./env.mjs";
import { hasHiddenChars } from "./hidden.mjs";
import { lostOf, markLost, noteQueued, noteTurn, restInFlight } from "./lost.mjs";
import { deliveredAs, forgetDelivered, noteDelivered } from "./once.mjs";
import { createPool } from "./pool.mjs";
import { REASON_BY_NOTICE_KIND, startFailure } from "./reasons.mjs";
import { START_LIMIT_MS, answered, endStart, settled } from "./start-wait.mjs";
import { CHAT_SUMMARY_FIELDS, LIMITS, TOKEN_FIELDS, isId } from "./protocol.mjs";

export { EngineError };

const DEFAULT_TITLE = "New chat";
const EFFORTS = Object.freeze(["low", "medium", "high", "xhigh", "max"]);
const MODES = Object.freeze(["default", "acceptEdits", "plan", "auto"]);

const PRESET = Object.freeze({ type: "preset", preset: "claude_code" });
const TITLE_LIMIT = 48;
/** @public */
export const NAME_LIMIT = 60;
const CLOSE_WAIT_MS = 3000;
const CATALOG_TTL_MS = 10 * 60 * 1000;
const MS_PER_MINUTE = 60 * 1000;
const STREAM_BLOCK_VERB = Object.freeze({
  thinking: "thinking",
  text: "writing",
  tool_use: "tool",
  server_tool_use: "tool",
});
const PROJECT_SOURCES = Object.freeze(["project", "local"]);
const RESTING_STATES = Object.freeze(["idle", "done", "error"]);
const TURN_BY_TYPE = Object.freeze({ assistant: true, stream_event: true, result: false });
const UNAVAILABLE_STATES = Object.freeze({
  closed: ["no_chat", "this chat is closed"],
  terminal: ["busy", "this chat is open in a terminal", "elsewhere"],
});

const emptyTokens = () => Object.fromEntries(TOKEN_FIELDS.map((field) => [field, 0]));

const badId = (value) => value !== undefined && !isId(value);

const errorText = (error) => (error instanceof Error ? error.message : String(error));

const defined = (entries) =>
  Object.fromEntries(
    entries.filter(([, value]) => value !== null && value !== undefined && value !== "")
  );

const pick = (source, fields) =>
  Object.fromEntries(
    fields.filter((field) => source[field] !== undefined).map((field) => [field, source[field]])
  );

export function pushable() {
  const items = [];
  let wake = null;
  let done = false;
  const release = () => {
    const resolve = wake;
    wake = null;
    if (resolve) resolve();
  };
  return {
    push(message) {
      items.push(message);
      release();
    },
    end() {
      done = true;
      release();
    },
    async *[Symbol.asyncIterator]() {
      while (true) {
        while (items.length > 0) yield items.shift();
        if (done) return;
        await new Promise((resolve) => {
          wake = resolve;
        });
      }
    },
  };
}

function usageTokens(usage = {}) {
  const input = usage.input_tokens ?? 0;
  const output = usage.output_tokens ?? 0;
  const cacheWrite = usage.cache_creation_input_tokens ?? 0;
  const cacheRead = usage.cache_read_input_tokens ?? 0;
  return { input, output, cacheRead, cacheWrite, total: input + output + cacheWrite };
}

function titleFrom(text) {
  const line = text.split("\n").find((part) => part.trim() !== "") ?? "";
  const flat = line.replace(/\s+/g, " ").trim();
  if (flat.length <= TITLE_LIMIT) return flat;
  return `${flat.slice(0, TITLE_LIMIT - 1).trimEnd()}…`;
}

function bounded(name, value, max) {
  if (value?.length > max) throw new EngineError("bad_args", `${name} is too long`);
}

function chatName(title) {
  const clean = typeof title === "string" ? title.trim() : "";
  if (hasHiddenChars(clean)) throw new EngineError("bad_args", "title has hidden characters");
  return [...clean].slice(0, NAME_LIMIT).join("").trimEnd();
}

function newRecord(chat, { cwd, session, sessions, title, titleBy, now }) {
  return {
    chat,
    session,
    sessions,
    cwd,
    space: null,
    tab: null,
    title,
    titleBy,
    model: null,
    effort: null,
    mode: null,
    pinned: false,
    created: now,
    updated: now,
    finished: 0,
    seen: 0,
    state: "idle",
    tokens: emptyTokens(),
  };
}

const compactCommand = (item) =>
  pick(item, ["name", "description", "argumentHint", "aliases", "builtin"]);
const compactModel = (item) =>
  pick(item, [
    "value",
    "resolvedModel",
    "displayName",
    "description",
    "supportsEffort",
    "supportedEffortLevels",
  ]);

/** @param {{ save?: (...args: any[]) => any, config?: any, chats?: any, [key: string]: any }} [options] */
export function createSessions({
  sdk = null,
  chats = {},
  config = {},
  save = () => {},
  now = Date.now,
  newId = randomUUID,
  baseEnv = process.env,
  trust = async () => true,
  pool: poolOverrides = {},
  occupant = async () => null,
  childExitMs = CHILD_EXIT_MS,
  startLimitMs = START_LIMIT_MS,
} = {}) {
  const settings = {
    pool: config.pool ?? LIMITS.POOL,
    idleCloseMs: (config.idleCloseMin ?? 10) * MS_PER_MINUTE,
    settingSources: config.settingSources ?? ["user", "project", "local"],
    phonePing: config.phonePing ?? true,
    catalogTtlMs: config.catalogTtlMs ?? CATALOG_TTL_MS,
    claudePath: config.claudePath ?? null,
  };
  const lostAtLoad = restInFlight(chats, now());
  const events = new EventEmitter();
  const contexts = new Map();
  const catalogs = new Map();
  const probes = new Map();
  let sdkLoad = null;
  let saveQueued = false;
  let stopping = false;

  const asks = createAsks({
    onAsk(chat, ask) {
      blockOn(chat);
      emit("ask", { chat, ask });
    },
    onAsked(chat, id) {
      emit("asked", { chat, id });
      unblock(chat);
    },
  });
  const pool = createPool({
    cap: settings.pool,
    idleCloseMs: settings.idleCloseMs,
    now,
    ...poolOverrides,
  });
  const holds = (chat) => {
    const c = contexts.get(chat);
    return pool.has(chat) || Boolean(c?.waking || c?.closing || c?.live);
  };
  const claims = createClaims({ chats, holds, occupant });

  function emit(name, payload) {
    try {
      events.emit(name, payload);
    } catch (error) {
      if (name !== "notice")
        notice(payload.chat ?? null, "error", `A listener of ${name} failed: ${errorText(error)}`);
    }
  }

  const getSdk = () => {
    if (sdk) return Promise.resolve(sdk);
    sdkLoad ??= import("@anthropic-ai/claude-agent-sdk").catch((error) => {
      sdkLoad = null;
      const text = `Could not load the Claude SDK: ${errorText(error)}`;
      throw new EngineError("engine", text, "sdk_missing");
    });
    return sdkLoad;
  };

  function record(chat) {
    if (!Object.hasOwn(chats, chat)) throw new EngineError("no_chat", `no chat ${String(chat)}`);
    return chats[chat];
  }

  function context(chat) {
    let found = contexts.get(chat);
    if (!found) {
      found = {
        queue: [],
        inflight: false,
        sent: false,
        epoch: 0,
        live: null,
        waking: null,
        starting: null,
        pumping: null,
        closing: null,
        current: null,
        working: null,
        interrupted: false,
        model: null,
        mode: null,
      };
      contexts.set(chat, found);
    }
    return found;
  }

  function persist() {
    if (saveQueued) return;
    saveQueued = true;
    queueMicrotask(() => {
      saveQueued = false;
      save(chats);
    });
  }

  const queuedRows = (c) => c.queue.filter((item) => item.visible);

  function statusOf(chat) {
    const rec = record(chat);
    const c = context(chat);
    return {
      chat,
      state: rec.state,
      title: capTitle(rec.title),
      model: rec.model ?? c.model,
      effort: rec.effort,
      mode: rec.mode ?? c.mode,
      cwd: rec.cwd,
      ...defined([
        ["space", rec.space],
        ["tab", rec.tab],
      ]),
      session: rec.session,
      unread: rec.finished > rec.seen,
      pinned: rec.pinned,
      working: c.working && { ...c.working },
      queued: queuedRows(c).length,
      tokens: { ...rec.tokens },
      ...lostOf(rec),
      ...backgroundOf(c.live),
    };
  }

  function summaryOf(chat) {
    const rec = record(chat);
    const full = { ...statusOf(chat), space: rec.space, tab: rec.tab, updated: rec.updated };
    const extras = { ...lostOf(rec), ...backgroundOf(context(chat).live) };
    return { ...pick(full, CHAT_SUMMARY_FIELDS), ...extras };
  }

  function notice(chat, level, text, extra = {}) {
    emit("notice", { ...defined([["chat", chat]]), level, text, ...extra });
  }

  function publish(chat) {
    emit("status", statusOf(chat));
  }

  function setState(chat, state) {
    const rec = record(chat);
    const c = context(chat);
    rec.state = state;
    if (state !== "working" && state !== "blocked" && state !== "starting") c.working = null;
    persist();
    publish(chat);
  }

  /** @param {string} chat @param {{ client?: string, dropped?: boolean }[]} items */
  function dropped(chat, items) {
    for (const item of items) {
      item.dropped = true;
      if (item.client) emit("dropped", { chat, client: item.client });
    }
  }

  function giveBack(chat) {
    const c = context(chat);
    const hadRows = queuedRows(c).length > 0;
    dropped(chat, c.queue);
    c.queue = [];
    if (hadRows) publishQueue(chat);
  }

  function publishQueue(chat) {
    const c = context(chat);
    const queued = queuedRows(c).map(({ id, text }) => ({ type: "queued", id, text }));
    noteQueued(record(chat), queued.length);
    persist();
    emit("queue", { chat, queued });
  }

  function startWorking(chat, verb) {
    context(chat).working = { since: now(), verb, tool: null, tokens: 0, shells: 0 };
  }

  function track(chat, patch) {
    const c = context(chat);
    if (!c.working) return;
    const before = { verb: c.working.verb, tool: c.working.tool, shells: c.working.shells };
    Object.assign(c.working, patch);
    const changed = Object.keys(before).some((field) => before[field] !== c.working[field]);
    if (changed) publish(chat);
  }

  function blockOn(chat) {
    const rec = record(chat);
    const c = context(chat);
    if (rec.state === "blocked" || UNAVAILABLE_STATES[rec.state]) return;
    if (!c.working) startWorking(chat, "waiting");
    track(chat, { verb: "waiting", tool: null });
    setState(chat, "blocked");
  }

  function unblock(chat) {
    const rec = record(chat);
    const c = context(chat);
    if (rec.state !== "blocked" || asks.count(chat) > 0) return;
    if (!c.inflight) {
      setState(chat, "idle");
      return;
    }
    track(chat, { verb: "thinking" });
    setState(chat, "working");
  }

  function remember(cwd, init) {
    catalogs.set(cwd, { commands: init.commands ?? [], models: init.models ?? [], at: now() });
    if (init.account) emit("account", init.account);
  }

  function queryOptions(chat, rec, child) {
    const resuming = rec.sessions.includes(rec.session);
    const session = resuming ? ["resume", rec.session] : ["sessionId", rec.session];
    return {
      cwd: rec.cwd,
      settingSources: settings.settingSources,
      systemPrompt: PRESET,
      tools: PRESET,
      includePartialMessages: true,
      promptSuggestions: true,
      canUseTool: (tool, input, options) => asks.request(chat, tool, input, options),
      env: sessionEnv(chat, { base: baseEnv, phonePing: settings.phonePing }),
      spawnClaudeCodeProcess: child.launch,
      ...defined([
        session,
        ["model", rec.model],
        ["effort", rec.effort],
        ["permissionMode", rec.mode],
        ["pathToClaudeCodeExecutable", settings.claudePath],
      ]),
    };
  }

  function discard(live) {
    live.closing = true;
    live.input.end();
    try {
      live.query?.close();
    } catch {
      return;
    }
  }

  function refuse(chat, blocked) {
    notice(chat, "error", blocked.message, { kind: blocked.kind });
    return new EngineError(blocked.code, blocked.message, REASON_BY_NOTICE_KIND[blocked.kind]);
  }

  async function startLive(chat, signal) {
    const rec = record(chat);
    if (!(await trust(rec.cwd))) throw refuse(chat, trustNeeded(rec.cwd));
    const { query } = await getSdk();
    const input = pushable();
    const background = createBackground({ now });
    const child = createChild();
    const live = {
      query: null,
      input,
      child,
      closing: false,
      loop: null,
      turning: false,
      background,
    };
    let init = null;
    try {
      live.query = query({ prompt: input, options: queryOptions(chat, rec, child) });
      init = await answered(live.query.initializationResult(), signal, startLimitMs);
    } catch (error) {
      retire(chat, live);
      const text = await child.explain(errorText(error));
      throw new EngineError("engine", `Claude failed to start: ${text}`, startFailure(text));
    }
    const blocked = checkAccount(init.account);
    if (blocked) {
      retire(chat, live);
      throw refuse(chat, blocked);
    }
    remember(rec.cwd, init);
    const c = context(chat);
    c.live = live;
    live.loop = consume(chat, live);
    return live;
  }

  function retire(chat, live) {
    const c = context(chat);
    discard(live);
    const closing = Promise.all([
      c.closing,
      live.loop && settleWithin(live.loop, CLOSE_WAIT_MS),
      live.child.end(childExitMs),
    ]).then(() => {
      if (c.closing === closing) c.closing = null;
    });
    c.closing = closing;
  }

  async function closeLive(chat) {
    const c = context(chat);
    const { live } = c;
    c.live = null;
    pool.release(chat);
    if (live) {
      delete record(chat).turning;
      retire(chat, live);
    }
    await c.closing;
  }

  const running = (c) =>
    c.inflight ||
    c.waking !== null ||
    c.live?.turning === true ||
    c.live?.background.busy() === true;

  function handleFor(chat) {
    const c = context(chat);
    return {
      busy: () => running(c) || c.queue.length > 0 || asks.count(chat) > 0,
      close: () => closeLive(chat),
    };
  }

  function ensureLive(chat) {
    const c = context(chat);
    if (c.live) {
      pool.touch(chat);
      return Promise.resolve(c.live);
    }
    if (c.waking && !c.starting.signal.aborted) return c.waking;
    const earlier = c.waking;
    c.starting = new AbortController();
    const { signal } = c.starting;
    const waking = (async () => {
      if (earlier) await settled(earlier);
      if (c.live) return c.live;
      return wake(chat, signal);
    })();
    c.waking = waking;
    const clear = () => {
      if (c.waking === waking) c.waking = null;
    };
    waking.then(clear, clear);
    return waking;
  }

  async function wake(chat, signal) {
    const c = context(chat);
    if (c.closing) await c.closing;
    await claims.claim(chat, record(chat).session);
    signal.throwIfAborted();
    const admitted = pool.admit(chat, handleFor(chat));
    if (!admitted.ok) throw new EngineError(admitted.code, admitted.message, "too_many");
    try {
      await admitted.closing;
      signal.throwIfAborted();
      const live = await startLive(chat, signal);
      const unpooled = !pool.has(chat) && !pool.admit(chat, handleFor(chat)).ok;
      if (unpooled || UNAVAILABLE_STATES[record(chat).state]) await closeLive(chat);
      return live;
    } catch (error) {
      pool.release(chat);
      throw error;
    }
  }

  function failDispatch(chat, before, error) {
    const c = context(chat);
    giveBack(chat);
    c.inflight = false;
    const keep = error instanceof EngineError && error.code === "busy";
    setState(chat, keep ? before : "error");
  }

  function dispatch(chat, live, item) {
    const rec = record(chat);
    const c = context(chat);
    c.queue.shift();
    if (item.visible) publishQueue(chat);
    live.input.push({
      type: "user",
      message: { role: "user", content: item.content },
      parent_tool_use_id: null,
    });
    c.sent = true;
    c.current = item;
    c.interrupted = false;
    delete rec.lost;
    noteDelivered(rec, item);
    startWorking(chat, "thinking");
    rec.updated = now();
    if (rec.autoTitle === undefined) {
      const title = titleFrom(item.text);
      if (title !== "") rec.autoTitle = title;
    }
    if (rec.titleBy === "auto" && rec.title === DEFAULT_TITLE && rec.autoTitle !== undefined)
      rec.title = rec.autoTitle;
    pool.touch(chat);
    setState(chat, "working");
    emit("sent", { chat, id: item.id, text: item.text, content: item.content, at: now() });
  }

  async function pump(chat) {
    const c = context(chat);
    if (c.inflight || c.queue.length === 0) return;
    c.inflight = true;
    const [mine] = c.queue;
    c.pumping = mine;
    const rec = record(chat);
    const before = RESTING_STATES.includes(rec.state) ? rec.state : "idle";
    const epoch = c.epoch;
    let live = c.live;
    if (!live) {
      startWorking(chat, "waking");
      setState(chat, "starting");
      try {
        live = await ensureLive(chat);
      } catch (error) {
        if (c.epoch === epoch) {
          failDispatch(chat, before, error);
          throw error;
        }
      }
    }
    if (c.pumping !== mine) return;
    if (c.epoch !== epoch || UNAVAILABLE_STATES[rec.state] || c.queue[0] !== mine) {
      abandon(chat, mine, before);
      return;
    }
    dispatch(chat, live, mine);
  }

  function abandon(chat, mine, before) {
    const c = context(chat);
    if (c.queue[0] === mine) dropped(chat, c.queue.splice(0, 1));
    c.inflight = false;
    c.interrupted = false;
    if (UNAVAILABLE_STATES[record(chat).state]) return;
    setState(chat, before);
    pump(chat).catch(reportPumpFailure(chat));
  }

  function reportPumpFailure(chat) {
    return (error) => notice(chat, "error", errorText(error));
  }

  function onInit(chat, msg, live) {
    const blocked = checkApiKeySource(msg.apiKeySource);
    const c = context(chat);
    if (blocked) {
      refuse(chat, blocked);
      asks.cancel(chat);
      if (c.sent && c.current) {
        forgetDelivered(record(chat), c.current.client);
        dropped(chat, [c.current]);
      }
      giveBack(chat);
      c.inflight = false;
      c.sent = false;
      c.live = null;
      pool.release(chat);
      retire(chat, live);
      setState(chat, "error");
      return;
    }
    const rec = record(chat);
    if (msg.session_id && msg.session_id !== rec.session) rec.session = msg.session_id;
    if (!rec.sessions.includes(rec.session)) rec.sessions.push(rec.session);
    c.model = msg.model ?? c.model;
    c.mode = msg.permissionMode ?? c.mode;
    persist();
  }

  function onReset(chat, msg) {
    const rec = record(chat);
    rec.session = msg.new_conversation_id;
    delete rec.lost;
    if (!rec.sessions.includes(rec.session)) rec.sessions.push(rec.session);
    persist();
    publish(chat);
  }

  function onResult(chat, msg) {
    const rec = record(chat);
    const c = context(chat);
    const usage = usageTokens(msg.usage);
    for (const field of TOKEN_FIELDS) rec.tokens[field] += usage[field];
    const stray = !c.inflight;
    const interrupted = c.interrupted;
    c.interrupted = false;
    c.inflight = false;
    c.sent = false;
    emit("result", {
      chat,
      usage,
      modelUsage: msg.modelUsage ?? {},
      subtype: msg.subtype,
      error: msg.is_error === true,
      session: msg.session_id ?? rec.session,
    });
    if (stray) {
      persist();
      return;
    }
    rec.updated = now();
    if (!interrupted) rec.finished = rec.updated;
    if (c.queue.length > 0) {
      c.working = null;
      pump(chat).catch(reportPumpFailure(chat));
      return;
    }
    if (interrupted) setState(chat, "idle");
    else if (msg.is_error === true) setState(chat, "error");
    else setState(chat, "done");
  }

  function onStream(chat, msg) {
    if (msg.parent_tool_use_id) return;
    const { event } = msg;
    const { working } = context(chat);
    if (event.type === "message_delta" && event.usage?.output_tokens && working)
      working.tokens = event.usage.output_tokens;
    if (event.type !== "content_block_start") return;
    const verb = STREAM_BLOCK_VERB[event.content_block.type];
    if (verb) track(chat, { verb, tool: event.content_block.name ?? null });
  }

  function onAssistant(chat, msg) {
    if (msg.parent_tool_use_id) return;
    if (msg.error === "authentication_failed")
      notice(chat, "error", "Claude is signed out", { kind: "signed_out" });
    const uses = (msg.message.content ?? []).filter((block) => block.type === "tool_use");
    if (uses.length > 0) track(chat, { verb: "tool", tool: uses.at(-1).name });
  }

  function onUser(chat, msg) {
    if (msg.parent_tool_use_id || !Array.isArray(msg.message.content)) return;
    if (msg.message.content.some((block) => block.type === "tool_result"))
      track(chat, { verb: "thinking", tool: null });
  }

  const SYSTEM_HANDLERS = {
    init: onInit,
    commands_changed(chat, msg) {
      const rec = record(chat);
      const known = catalogs.get(rec.cwd);
      catalogs.set(rec.cwd, { commands: msg.commands, models: known?.models ?? [], at: now() });
    },
    thinking_tokens(chat, msg) {
      const { working } = context(chat);
      if (working) working.tokens = msg.estimated_tokens;
      track(chat, { verb: "thinking", tool: null });
    },
    background_tasks_changed(chat, msg) {
      track(chat, { shells: msg.tasks.filter((task) => task.task_type === "local_bash").length });
    },
  };

  const MESSAGE_HANDLERS = {
    system: (chat, msg, live) => SYSTEM_HANDLERS[msg.subtype]?.(chat, msg, live),
    stream_event: onStream,
    assistant: onAssistant,
    user: onUser,
    result: onResult,
    conversation_reset: onReset,
  };

  function hearTurn(chat, live, msg) {
    if (msg.parent_tool_use_id || !Object.hasOwn(TURN_BY_TYPE, msg.type)) return;
    live.turning = TURN_BY_TYPE[msg.type];
    if (context(chat).live === live && noteTurn(record(chat), live.turning)) persist();
  }

  function handleMessage(chat, live, msg) {
    pool.touch(chat);
    const before = live.background.count();
    live.background.hear(msg);
    hearTurn(chat, live, msg);
    emit("message", { chat, msg });
    MESSAGE_HANDLERS[msg.type]?.(chat, msg, live);
    if (live.background.count() !== before) publish(chat);
  }

  function restEnded(chat, live) {
    const rec = record(chat);
    if (!live.turning && !live.background.busy()) return;
    if (live.turning) markLost(rec, now(), true);
    persist();
    publish(chat);
  }

  function ended(chat, live, failure) {
    const c = context(chat);
    if (c.live !== live) return;
    c.live = null;
    pool.release(chat);
    asks.cancel(chat);
    if (live.closing) return;
    if (!c.inflight) {
      restEnded(chat, live);
      return;
    }
    c.inflight = false;
    c.sent = false;
    notice(chat, "error", failure ? `Claude stopped: ${failure}` : "Claude stopped unexpectedly", {
      kind: "claude_stopped",
    });
    setState(chat, "error");
  }

  async function consume(chat, live) {
    try {
      for await (const msg of live.query) {
        try {
          handleMessage(chat, live, msg);
        } catch (error) {
          notice(chat, "error", errorText(error));
        }
      }
      ended(chat, live, null);
    } catch (error) {
      ended(chat, live, await live.child.explain(errorText(error)));
    }
  }

  function guard(chat) {
    const rec = record(chat);
    const unavailable = UNAVAILABLE_STATES[rec.state];
    if (unavailable) throw new EngineError(...unavailable);
    return rec;
  }

  async function probe(cwd) {
    const { query } = await getSdk();
    const trusted = await trust(cwd);
    const input = pushable();
    const handle = query({
      prompt: input,
      options: {
        cwd,
        settingSources: settings.settingSources.filter(
          (source) => trusted || !PROJECT_SOURCES.includes(source)
        ),
        systemPrompt: PRESET,
        tools: PRESET,
        env: sessionEnv("catalog", { base: baseEnv, phonePing: false }),
      },
    });
    try {
      const init = await handle.initializationResult();
      const blocked = checkAccount(init.account);
      if (blocked) throw refuse(null, blocked);
      remember(cwd, init);
      return catalogs.get(cwd);
    } catch (error) {
      if (error instanceof EngineError) throw error;
      throw new EngineError("engine", `Claude failed to start: ${errorText(error)}`);
    } finally {
      input.end();
      handle.close();
    }
  }

  async function catalog(target) {
    const cwd = target.chat === undefined ? target.cwd : record(target.chat).cwd;
    if (typeof cwd !== "string" || cwd === "")
      throw new EngineError("bad_args", "chat or cwd required");
    const hit = catalogs.get(cwd);
    if (hit && now() - hit.at < settings.catalogTtlMs) return hit;
    if (!probes.has(cwd))
      probes.set(
        cwd,
        probe(cwd).finally(() => probes.delete(cwd))
      );
    return probes.get(cwd);
  }

  function open({ chat, cwd, resume, title }) {
    if (typeof cwd !== "string" || !cwd.startsWith("/"))
      throw new EngineError("bad_args", "cwd must be an absolute path");
    bounded("cwd", cwd, TEXT_LIMITS.CWD);
    if (badId(chat) || badId(resume))
      throw new EngineError("bad_args", "chat and resume must be 1-80 letters, digits, - or _");
    if (chat !== undefined && Object.hasOwn(chats, chat)) {
      const known = chats[chat];
      if (resume && !sameSession(resume, known.session) && holds(chat))
        throw new EngineError("busy", "this chat is running another session; close it first");
      known.cwd = cwd;
      if (resume) {
        known.session = resume;
        if (!known.sessions.includes(resume)) known.sessions.push(resume);
      }
      if (known.state === "closed" || known.state === "terminal") known.state = "idle";
      persist();
      publish(known.chat);
      return { chat: known.chat, session: known.session };
    }
    const id = chat ?? newId();
    const session = resume ?? newId();
    chats[id] = newRecord(id, {
      cwd,
      session,
      sessions: resume ? [resume] : [],
      title: title ? capTitle(title) : DEFAULT_TITLE,
      titleBy: title ? "owner" : "auto",
      now: now(),
    });
    persist();
    publish(id);
    return { chat: id, session };
  }

  /** @param {string} chat @param {{ text?: string, content?: any, client?: string }} [message] */
  async function send(chat, { text, content, client } = {}) {
    guard(chat);
    if (stopping) throw new EngineError("busy", "the chat engine is stopping");
    if (typeof text !== "string" || (text.trim() === "" && !content))
      throw new EngineError("bad_args", "nothing to send");
    const c = context(chat);
    const item = {
      id: newId(),
      client,
      text,
      content: content ?? text,
      visible: c.inflight || c.queue.length > 0,
    };
    c.queue.push(item);
    if (item.visible) {
      publishQueue(chat);
      publish(chat);
    }
    await pump(chat);
    return { id: item.id, queued: item.visible, ...(item.dropped && { dropped: true }) };
  }

  async function interrupt(chat, { dropQueue = false } = {}) {
    record(chat);
    const c = context(chat);
    if (dropQueue && queuedRows(c).length > 0) {
      dropped(chat, queuedRows(c));
      c.queue = c.queue.filter((item) => !item.visible);
      publishQueue(chat);
      publish(chat);
    }
    if (!c.inflight) return { interrupted: false };
    c.epoch += 1;
    c.interrupted = true;
    endStart(c);
    asks.cancel(chat);
    if (c.sent && c.live) await c.live.query.interrupt();
    return { interrupted: true };
  }

  function dequeue(chat, id) {
    record(chat);
    const c = context(chat);
    const index = c.queue.findIndex((item) => item.id === id && item.visible);
    if (index < 0) throw new EngineError("bad_args", "no such queued message");
    dropped(chat, c.queue.splice(index, 1));
    publishQueue(chat);
    publish(chat);
    return { removed: true };
  }

  function answer(chat, reply) {
    const rec = record(chat);
    const target = asks.list(chat).find((ask) => ask.id === reply.ask);
    const failure = asks.answer(chat, reply);
    if (failure) throw new EngineError(failure.code, failure.message);
    if (target?.kind === "plan" && reply.mode && reply.decision !== "deny") {
      rec.mode = reply.mode;
      persist();
      publish(chat);
    }
    return { answered: true };
  }

  function available(chat) {
    return { cwd: guard(chat).cwd };
  }

  function inject(chat, message) {
    guard(chat);
    const { live } = context(chat);
    if (!live) return false;
    live.input.push(message);
    pool.touch(chat);
    return true;
  }

  async function control(chat, run) {
    const c = context(chat);
    if (!c.live) return;
    try {
      await run(c.live.query);
    } catch (error) {
      throw new EngineError("engine", errorText(error));
    }
  }

  async function model(chat, value) {
    const rec = guard(chat);
    if (typeof value !== "string" || value === "")
      throw new EngineError("bad_args", "model must be a non-empty string");
    bounded("model", value, TEXT_LIMITS.NAME);
    await control(chat, (query) => query.setModel(value));
    rec.model = value;
    persist();
    publish(chat);
    return { model: value };
  }

  async function effort(chat, level) {
    const rec = guard(chat);
    if (!EFFORTS.includes(level))
      throw new EngineError("bad_args", `effort must be one of ${EFFORTS.join(", ")}`);
    await control(chat, (query) => query.applyFlagSettings({ effortLevel: level }));
    rec.effort = level;
    persist();
    publish(chat);
    return { effort: level };
  }

  async function mode(chat, value) {
    const rec = guard(chat);
    if (!MODES.includes(value))
      throw new EngineError("bad_args", `mode must be one of ${MODES.join(", ")}`);
    await control(chat, (query) => query.setPermissionMode(value));
    rec.mode = value;
    persist();
    publish(chat);
    return { mode: value };
  }

  async function rename(chat, title) {
    const rec = record(chat);
    const clean = chatName(title);
    const shown = clean || (rec.autoTitle ?? DEFAULT_TITLE);
    rec.title = shown;
    rec.titleBy = "owner";
    if (clean === "") rec.titleBy = "auto";
    persist();
    publish(chat);
    if (rec.sessions.includes(rec.session)) {
      const loaded = await getSdk();
      try {
        await loaded.renameSession?.(rec.session, shown, { dir: rec.cwd });
      } catch (error) {
        notice(chat, "warn", `Could not rename the saved session: ${errorText(error)}`);
      }
    }
    return { title: shown };
  }

  function mark(chat, field, value) {
    const rec = record(chat);
    rec[field] = value;
    persist();
    publish(chat);
    return {};
  }

  function bind(chat, { tab, space }) {
    const rec = record(chat);
    bounded("tab", tab, TEXT_LIMITS.NAME);
    bounded("space", space, TEXT_LIMITS.NAME);
    rec.tab = tab;
    if (space !== undefined) rec.space = space;
    persist();
    publish(chat);
    return {};
  }

  function seen(chat) {
    const rec = record(chat);
    rec.seen = now();
    if (rec.state === "done") rec.state = "idle";
    persist();
    publish(chat);
    return {};
  }

  async function close(chat) {
    record(chat);
    const c = context(chat);
    giveBack(chat);
    c.epoch += 1;
    c.inflight = false;
    c.sent = false;
    asks.cancel(chat);
    await restAs(chat, "closed");
    return {};
  }

  async function restAs(chat, state) {
    const rec = record(chat);
    rec.state = state;
    persist();
    await Promise.all([endStart(context(chat)), closeLive(chat)]);
    setState(chat, rec.state);
  }

  async function release(chat) {
    const rec = record(chat);
    const c = context(chat);
    if (c.inflight || c.live?.turning === true || asks.count(chat) > 0)
      throw new EngineError("busy", "stop the chat before opening it in a terminal");
    if (!rec.sessions.includes(rec.session))
      throw new EngineError("bad_args", "this chat has not started a session yet");
    await restAs(chat, "terminal");
    if (rec.state !== "terminal") throw new EngineError("busy", "this chat was opened again");
    return { session: rec.session, cwd: rec.cwd };
  }

  async function shutdown() {
    stopping = true;
    for (const chat of Object.keys(chats)) {
      const c = context(chat);
      markLost(chats[chat], now(), c.live?.turning);
      giveBack(chat);
      c.epoch += 1;
      c.inflight = false;
      c.sent = false;
      asks.cancel(chat);
    }
    const starts = [...contexts.values()].map(endStart);
    await pool.drain();
    await Promise.all([...contexts.keys()].map((chat) => closeLive(chat)));
    await Promise.all(starts);
    restInFlight(chats, now());
    saveQueued = false;
    save(chats);
    return {};
  }

  pool.start();

  return {
    events,
    open,
    reopen: async (msg) => open(await claims.reopening(msg)),
    delivered: (chat, client) => deliveredAs(record(chat), client),
    recover: () => {
      if (lostAtLoad > 0) persist();
    },
    send,
    interrupt,
    dequeue,
    answer,
    model,
    effort,
    mode,
    rename,
    bind,
    seen,
    close,
    release,
    shutdown,
    available,
    inject,
    pin: (chat, pinned) => mark(chat, "pinned", pinned === true),
    context: (chat) => send(chat, { text: "/context" }),
    commands: async (target) => ({
      commands: (await catalog(target)).commands.map(compactCommand),
    }),
    models: async (target) => ({ models: (await catalog(target)).models.map(compactModel) }),
    status: (chat) => statusOf(chat),
    list: () => Object.keys(chats).map(summaryOf),
    summary: summaryOf,
    pendingAsks: () => asks.entries(),
    busy: () => [...contexts.values()].some(running) || asks.count() > 0,
    live: () => pool.chats(),
    records: () => chats,
  };
}
