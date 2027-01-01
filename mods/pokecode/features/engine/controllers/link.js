import { appHome, checking, home, readTextFile, writeTextFile } from "herdr";
import { connect } from "net";
import * as fs from "fs/promises";
import { exec, hc, watchFolder } from "../../../shared/lib/io/commands.js";
import {
  applyEvent,
  chatOf,
  clearNotice,
  createChatState,
  drainChanges,
  drainEvicted,
  noteBound,
  quietTail,
  removeItem,
  summaryList,
  topicOf,
} from "../../../shared/store/chat-state.js";
import { dismissEnded, dropHeld } from "../../../shared/store/held-cards.js";
import { MOD_DIR } from "../../../shared/assets/assets.js";
import { expandHome } from "../../../shared/theme/tokens.js";
import { STALE_AFTER_MS } from "../../../shared/utils/last-seen.js";
import { createTailStore } from "../../../shared/store/tail-store.js";
import { safely } from "../../../shared/lib/io/safely.js";
import { watchChannel } from "./link-ping.js";
import { createRepair } from "./repair.js";
import { createTrouble } from "./trouble.js";
import { createChatPages } from "./chat-pages.js";
import { encodeMessage, fitsLine, parseMessage } from "./wire.js";
import { describe, linkError, noop, openers, shut } from "./link-channels.js";
import { IMPOSTOR, greet } from "./greet.js";
import { createPresence } from "./presence.js";

export const TRANSPORTS = ["tcp", "ws", "files"];
export const BACKOFF_MS = [500, 1000, 2000, 4000, 8000];

const LINK_FILE = ".pokecode-link.json";
const DAEMON_FILE = "daemon.json";
const DEFAULT_TURNS = 40;
const DEFAULTS = Object.freeze({
  helloMs: 2000,
  requestMs: 10000,
  sendMs: 75000,
  startMs: 8000,
  pollMs: 500,
  killMs: 5000,
  launchMs: 10000,
  pingMs: 15000,
  pingMisses: 2,
  keepaliveMs: 300000,
  burst: 64,
  closedMs: 50,
});
const TIMED_OUT = Symbol("timed out");
const LOST_CODES = new Set(["no_chat", "path", "bad_args"]);
const FORGOTTEN_SESSION = "expected hello";

export function herdrHost(cx, webSocket) {
  return {
    home,
    modBase: () => `${appHome()}/${MOD_DIR}`,
    checking,
    now: () => Date.now(),
    sleep: (ms) => cx.sleep(ms),
    readText: (path) => readTextFile(path),
    writeText: (path, text, expected) => writeTextFile(path, text, expected),
    watch: (path) => watchFolder(path),
    listDir: async (path) => {
      try {
        return await fs.readdir(path);
      } catch {
        return null;
      }
    },
    makeDir: (path) => fs.mkdir(path, { recursive: true }),
    run: (command, args, timeout) => exec(command, args, { timeout }),
    runHc: (args) => hc(args),
    connectTcp: (port) => connect("127.0.0.1", port),
    connectWs: async (port) => {
      if (!webSocket) throw linkError("engine", "no WebSocket client was given to the link");
      return webSocket.connect(`ws://127.0.0.1:${port}/`);
    },
  };
}

function parseInfo(text) {
  if (typeof text !== "string") return null;
  const info = parseMessage(text);
  if (info === null || typeof info.token !== "string") return null;
  return info;
}

export function createLink(options) {
  const host = options.host;
  const settings = options.config ?? {};
  const tuning = {
    ...DEFAULTS,
    helloMs: settings.link?.helloMs ?? DEFAULTS.helloMs,
    ...options.tuning,
  };
  const backoff = options.backoffMs ?? BACKOFF_MS;
  const open = openers(host, tuning);
  const presence = createPresence((args) => send("presence", args));
  const state = createChatState();
  const pending = new Map();
  const watched = new Map();
  const versions = new Map();
  const waiters = new Map();
  const tails = createTailStore({
    request: (op, args) => request(op, args),
    state,
    wake: (topics) => wake(topics),
    now: () => host.now(),
    sleep: (ms) => host.sleep(ms),
  });
  const usageWatches = new Map();
  const trouble = createTrouble((topics) => wake(topics));
  const pages = createChatPages({
    request: (op, args) => request(op, args),
    state,
    wake: (topics) => wake(topics),
  });
  const repair = createRepair({
    host,
    request: (op, args) => request(op, args),
    readDaemon: () => readDaemon(),
    restart: () => restart(),
    outage: () => (phase === "up" ? null : outage),
    summaries: () => summaryList(state),
    timeout: tuning.killMs,
  });
  let outage = null;
  let sequence = 0;
  let current = null;
  let winner = null;
  let phase = "down";
  let lostAt = null;
  let failure = null;
  let closed = false;
  let running = null;
  let nudge = null;
  let nudged = false;
  /** @type {(...args: any[]) => any} */
  let release = noop;
  const closing = new Promise((resolve) => {
    release = resolve;
  });

  const stateDir = () =>
    expandHome(settings.stateDir ?? "~/.local/state/pokecode/pokecode", host.home());
  const daemonDir = () =>
    expandHome(settings.daemonDir ?? "~/.local/share/pokecode/pokecoded", host.home());
  const linkPath = () => `${host.modBase()}/${LINK_FILE}`;

  function wake(topics) {
    for (const topic of topics) {
      const version = (versions.get(topic) ?? 0) + 1;
      versions.set(topic, version);
      const list = waiters.get(topic) ?? [];
      waiters.delete(topic);
      for (const resolve of list) resolve(version);
    }
  }

  function afterClose() {
    return Promise.resolve()
      .then(() => host.sleep(tuning.closedMs))
      .then(
        () => null,
        () => null
      );
  }

  function next(topic, after) {
    if (closed) return afterClose();
    const version = versions.get(topic) ?? 0;
    if (after !== undefined && version > after) return Promise.resolve(version);
    return new Promise((resolve) => {
      waiters.set(topic, [...(waiters.get(topic) ?? []), resolve]);
    });
  }

  function yieldTurn() {
    return Promise.resolve()
      .then(() => host.sleep(0))
      .catch(noop);
  }

  function setPhase(value) {
    if (phase === value) return;
    phase = value;
    if (value === "up") {
      repair.forget();
      lostAt = null;
      outage = null;
      state.notice = null;
      trouble.linkUp();
    }
    if (value !== "up" && lostAt === null) {
      lostAt = host.now();
      tails.linkDown();
      wake(dropHeld(state));
      Promise.resolve(host.sleep(STALE_AFTER_MS)).then(() => wake(["status"]), noop);
    }
    wake(["link", "status"]);
  }

  async function within(ms, label, work) {
    const limit = host.sleep(ms).then(() => TIMED_OUT);
    const result = await Promise.race([work, limit]);
    if (result === TIMED_OUT) throw linkError("timeout", `${label} timed out after ${ms} ms`);
    return result;
  }

  async function readDaemon() {
    return parseInfo(await host.readText(`${stateDir()}/${DAEMON_FILE}`));
  }

  async function waitChange(left) {
    let watch = null;
    try {
      watch = host.watch(stateDir());
    } catch {
      watch = null;
    }
    const timer = host.sleep(Math.min(left, tuning.pollMs));
    if (watch === null) await timer;
    else await Promise.race([watch.then(noop, () => timer), timer]);
    watch?.cancel();
  }

  async function launch() {
    const name = settings.daemonName ?? "pokecoded";
    const args = [
      "run",
      "--bg",
      "--name",
      name,
      "--no-parent",
      "--no-notify",
      "--rm",
      "--cwd",
      daemonDir(),
      "--",
      "/bin/zsh",
      "-lic",
      "exec node bin/pokecoded.mjs",
    ];
    try {
      const result = await within(tuning.launchMs, "launch", host.runHc(args));
      return result.code === 0;
    } catch {
      return false;
    }
  }

  async function ensureDaemon() {
    const known = await readDaemon();
    if (known !== null && (await repair.alive(known))) return known;
    if (host.checking() || settings.daemon?.autostart === false) return null;
    if (!(await launch())) return null;
    const deadline = host.now() + tuning.startMs;
    for (;;) {
      const info = await readDaemon();
      const fresh = known === null || info?.pid !== known.pid || info?.started !== known.started;
      if (info !== null && fresh) return info;
      const left = deadline - host.now();
      if (left <= 0) return null;
      await waitChange(left);
    }
  }

  async function transportOrder(info) {
    const wanted = (settings.link?.order ?? TRANSPORTS).filter((name) => TRANSPORTS.includes(name));
    const order = wanted.length > 0 ? wanted : TRANSPORTS;
    if (info.proves) return order.filter((name) => name === "tcp");
    const remembered = parseMessage((await host.readText(linkPath())) ?? "")?.transport;
    if (!order.includes(remembered)) return order;
    return [remembered, ...order.filter((name) => name !== remembered)];
  }

  async function remember(kind) {
    try {
      const known = await host.readText(linkPath());
      if (parseMessage(known ?? "")?.transport === kind) return;
      await host.writeText(linkPath(), JSON.stringify({ transport: kind, at: host.now() }), known);
    } catch {
      noop();
    }
  }

  async function dial(kind, info, holder) {
    try {
      const reply = await greet({ info, holder, open: () => open[kind](info) });
      return { kind, channel: holder.channel, hello: reply };
    } catch (error) {
      if (holder.channel !== null) shut(holder.channel);
      throw error;
    }
  }

  async function connectVia(kind, info) {
    const holder = { channel: null };
    const work = dial(kind, info, holder);
    try {
      return await within(tuning.helloMs, kind, work);
    } catch (error) {
      if (holder.channel !== null) shut(holder.channel);
      work.then((late) => shut(late.channel), noop);
      throw error;
    }
  }

  async function connectSession() {
    const info = await ensureDaemon();
    if (info === null) {
      failure = "the chat engine is not running";
      const missing = !host.checking() && (await repair.missing(daemonDir(), tuning.launchMs));
      outage = { reason: missing ? "not_installed" : "unanswered", alive: false };
      return null;
    }
    for (const kind of await transportOrder(info)) {
      try {
        return await connectVia(kind, info);
      } catch (error) {
        failure = `${kind}: ${describe(error)}`;
        if (error.code === IMPOSTOR) break;
      }
    }
    outage = { reason: "unanswered", alive: true };
    return null;
  }

  function failPending(error) {
    const entries = [...pending.values()];
    pending.clear();
    for (const entry of entries) entry.reject(error);
  }

  const TRACKERS = {
    watch: (args) => watched.set(args.chat, args.turns ?? DEFAULT_TURNS),
    unwatch: (args) => watched.delete(args.chat),
    close: (args) => watched.delete(args.chat),
    release: (args) => watched.delete(args.chat),
    untail: (args) => {
      quietTail(state, args.key);
      wake([topicOf(args.key)]);
    },
    watchUsage: (args) => {
      usageWatches.delete(args.harness);
      if (args.on === true) usageWatches.set(args.harness, { ...args });
    },
    dequeue: (args) => wake(removeItem(state, args.chat, args.id)),
  };

  function settle(message) {
    const entry = pending.get(message.req);
    if (entry === undefined) return;
    pending.delete(message.req);
    if (message.ev === "err") {
      const { code, reason, where, terminal, chat } = message;
      const refusal = reason && { reason, where, terminal, chat };
      entry.reject(Object.assign(linkError(code, message.message), refusal));
      return;
    }
    if (entry.op === "list" && entry.args.from) message.paged = true;
    TRACKERS[entry.op]?.(entry.args);
    trouble.done(entry.op, entry.args);
    entry.resolve(message);
  }

  function forget(key) {
    watched.delete(key);
    request("unwatch", { chat: key }).catch(noop);
  }

  function dispatch(message) {
    if ((message.ev === "ok" || message.ev === "err") && typeof message.req === "number")
      settle(message);
    if (
      message.ev === "err" &&
      message.code === "bad_args" &&
      message.message === FORGOTTEN_SESSION &&
      current !== null
    )
      shut(current);
    let topics = [];
    try {
      if (message.ev === "status" && message.state === "working") recovered(message.chat);
      topics = applyEvent(state, message);
      tails.observe(message);
      if (message.moreChats === true && message.paged !== true) pages.follow(message.next);
    } catch (error) {
      failure = `bad ${String(message.ev)} event: ${describe(error)}`;
    }
    for (const key of drainEvicted(state)) forget(key);
    wake(topics);
  }

  function recovered(chat) {
    state.notice = null;
    trouble.working(chat);
    wake(clearNotice(state, chat));
  }

  function noted(op, args) {
    if (op !== "bind") return send(op, args);
    return send(op, args).then((reply) => {
      wake(noteBound(state, args));
      return reply;
    });
  }

  function request(op, args = {}) {
    return noted(op, args).catch((error) => {
      throw trouble.failed(op, args, error);
    });
  }

  function send(op, args) {
    if (current === null || closed)
      return Promise.reject(linkError("link_down", "the chat engine link is down"));
    sequence += 1;
    const req = sequence;
    const message = { ...args, op, req };
    if (!fitsLine(encodeMessage(message)))
      return Promise.reject(linkError("too_large", `${op} is larger than one line`));
    const result = new Promise((resolve, reject) => {
      pending.set(req, { op, args, resolve, reject });
    });
    const abandon = (error) => {
      const entry = pending.get(req);
      pending.delete(req);
      entry?.reject(error);
    };
    const channel = current;
    (async () => channel.send(message))().catch(abandon);
    const limit = op === "send" ? tuning.sendMs : tuning.requestMs;
    host
      .sleep(limit)
      .then(() => abandon(linkError("timeout", `${op} got no answer in ${limit} ms`)));
    return result;
  }

  function dropWhenLost(table, key) {
    return (error) => {
      if (LOST_CODES.has(error.code)) table.delete(key);
    };
  }

  function replay() {
    presence.resend();
    for (const [chat, turns] of watched)
      request("watch", { chat, turns }).catch(dropWhenLost(watched, chat));
    tails.replay();
    for (const [harness, args] of usageWatches) {
      if (harness !== undefined && !state.hello?.quotaHarnesses.includes(harness)) continue;
      request("watchUsage", args).catch(noop);
    }
  }

  async function serve(session) {
    const channel = session.channel;
    let heard = host.now();
    /** @type {(value?: unknown) => void} */
    let endSession = noop;
    const ended = new Promise((resolve) => {
      endSession = resolve;
    });
    try {
      current = channel;
      winner = session.kind;
      failure = null;
      dispatch(session.hello);
      setPhase("up");
      remember(session.kind);
      replay();
      watchChannel({
        sleep: (ms) => host.sleep(ms),
        ping: () => request("list"),
        beat: () => safely("link", presence.resend),
        quiet: () => host.now() - heard >= tuning.pingMs,
        ended,
        intervalMs: tuning.pingMs,
        limit: tuning.pingMisses,
        onDead: () => {
          failure = `no answer from the chat engine in ${tuning.pingMisses} checks`;
          shut(channel);
        },
      }).catch(noop);
      let streak = 0;
      for (
        let message = await channel.receive();
        message !== null;
        message = await channel.receive()
      ) {
        heard = host.now();
        dispatch(message);
        streak += 1;
        if (streak < tuning.burst) continue;
        streak = 0;
        await yieldTurn();
      }
    } catch (error) {
      failure = describe(error);
    } finally {
      endSession();
      shut(channel);
      current = null;
      winner = null;
      failPending(linkError("link_down", "the chat engine link dropped"));
    }
  }

  function pause(ms) {
    if (nudged) return Promise.resolve();
    return Promise.race([
      host.sleep(ms),
      closing,
      new Promise((resolve) => {
        nudge = resolve;
      }),
    ]);
  }

  async function loop() {
    let failures = 0;
    while (!closed) {
      setPhase("connecting");
      const session = await connectSession().catch((error) => {
        failure = describe(error);
        return null;
      });
      if (closed) {
        if (session !== null) shut(session.channel);
        break;
      }
      if (session !== null) {
        failures = 0;
        await serve(session);
      }
      if (closed) break;
      setPhase("down");
      await pause(backoff[Math.min(failures, backoff.length - 1)]);
      nudge = null;
      if (nudged) failures = 0;
      nudged = false;
      if (session === null) failures += 1;
    }
  }

  async function supervise() {
    let crashes = 0;
    while (!closed) {
      try {
        await loop();
      } catch (error) {
        failure = describe(error);
        crashes += 1;
        setPhase("down");
        await pause(backoff[Math.min(crashes - 1, backoff.length - 1)]);
        nudge = null;
        nudged = false;
      }
    }
  }

  function run() {
    if (running === null) running = supervise();
    return running;
  }

  function restart() {
    if (closed) return;
    repair.forget();
    nudged = true;
    nudge?.();
    if (current !== null) shut(current);
  }

  function close() {
    if (closed) return;
    closed = true;
    tails.linkDown();
    release();
    if (current !== null) shut(current);
    failPending(linkError("link_down", "the chat engine link was closed"));
    const lists = [...waiters.values()];
    waiters.clear();
    for (const list of lists) for (const resolve of list) resolve(null);
  }

  return {
    options,
    state,
    ensureDaemon,
    run,
    restart,
    restartEngine: repair.restartEngine,
    restarting: repair.restarting,
    restartWarning: repair.restartWarning,
    request,
    declare: presence.declare,
    dismissHeld: (chat) => wake(dismissEnded(state, chat)),
    outage: () => (phase === "up" ? null : outage),
    trouble,
    tails,
    lostAt: () => lostAt,
    next,
    close,
    transport: () => winner,
    status: () => phase,
    error: () => failure,
    chat: (key) => chatOf(state, key),
    summaries: () => summaryList(state),
    changes: () => drainChanges(state),
    dismiss: (key) => wake(clearNotice(state, key)),
  };
}
