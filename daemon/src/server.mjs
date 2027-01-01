import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import net from "node:net";
import { DEFAULT_HARNESS } from "./harness-id.mjs";
import { createLanes } from "./lanes.mjs";
import { PENDING_MAX, createSlots, createThrottle } from "./slots.mjs";
import { ERROR_CODES, LIMITS, PROTOCOL_VERSION, validateOp } from "./protocol.mjs";

export const LOOPBACK = "127.0.0.1";

const MAX_BUFFERED_BYTES = 8 * 1024 * 1024;
const CLOSE_GRACE_MS = 500;
const MAX_CONNECTIONS = 32;
const NEWLINE = 0x0a;

const ROUTES = {
  snapshot: "chat",
  page: "chat",
  item: "chat",
  patch: "chat",
  delta: "chat",
  activity: "chat",
  suggest: "chat",
  usage: "usage",
  quota: "quota",
};

const INTEREST = {
  watch: { set: "watches", field: "chat", add: true },
  unwatch: { set: "watches", field: "chat", add: false },
  tail: { set: "tails", field: "key", add: true },
  untail: { set: "tails", field: "key", add: false },
};

const acknowledge = async () => ({});

const DEFAULT_HANDLERS = { unwatch: acknowledge, untail: acknowledge, watchUsage: acknowledge };

/** @type {(...args: any[]) => any} */
const noop = () => {};

export class OpError extends Error {
  constructor(code, message, reason, details) {
    super(message);
    if (!ERROR_CODES.includes(code)) throw new TypeError(`unknown error code ${String(code)}`);
    this.name = "OpError";
    this.code = code;
    this.reason = reason;
    this.details = details;
  }
}

const withReq = (event, req) => {
  if (req === undefined) return event;
  return { ...event, req };
};

const attempt = (action) => {
  try {
    action();
    return true;
  } catch {
    return false;
  }
};

export const helloProof = (token, nonce) =>
  createHmac("sha256", token).update(`pokecoded:${nonce}`).digest("hex");

export const listenerProof = (token, nonce) =>
  createHmac("sha256", token).update(`pokecoded-prove:${nonce}`).digest("hex");

const NONCE = /^[0-9a-f]{32}$/;

const digest = (value) => createHash("sha256").update(String(value)).digest();

function failure(error) {
  if (error instanceof OpError) {
    const { code, message, reason, details } = error;
    return { ...details, code, message, ...(reason ? { reason } : {}) };
  }
  if (error instanceof Error) return { code: "engine", message: error.message };
  return { code: "engine", message: String(error) };
}

function numberOr(value, fallback) {
  if (typeof value === "number") return value;
  return fallback;
}

function parse(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

function claimQuota(conn, harness, msg) {
  const had = conn.quotas.has(harness);
  const page = conn.quotas.get(harness);
  const set = (on, value) => {
    if (on) return conn.quotas.set(harness, value);
    return conn.quotas.delete(harness);
  };
  set(msg.on, msg.page === true);
  return () => set(had, page);
}

function claimUsage(conn, msg) {
  const harness = msg.harness ?? DEFAULT_HARNESS;
  if (harness !== DEFAULT_HARNESS) return claimQuota(conn, harness, msg);
  const was = conn.usage;
  conn.usage = msg.on;
  return () => {
    conn.usage = was;
  };
}

function claim(conn, msg) {
  const interest = INTEREST[msg.op];
  if (interest) {
    const set = conn[interest.set];
    const key = msg[interest.field];
    const had = set.has(key);
    if (interest.add) set.add(key);
    else set.delete(key);
    return () => {
      if (had) set.add(key);
      else set.delete(key);
    };
  }
  if (msg.op === "watchUsage") return claimUsage(conn, msg);
  return noop;
}

/** @param {{ token?: string, hello?: (conn: any) => any, handlers?: any, helloMs?: number, maxLine?: number, onHello?: (...args: any[]) => any, onDisconnect?: (...args: any[]) => any, onOp?: (...args: any[]) => any }} [options] */
export function createHub({
  token,
  hello = () => ({}),
  handlers = {},
  helloMs = LIMITS.HELLO_MS,
  maxLine = LIMITS.LINE_BYTES,
  onHello = noop,
  onDisconnect = noop,
  onOp = noop,
} = {}) {
  const expected = digest(token);
  const conns = new Set();
  let counter = 0;
  const rejections = createThrottle();

  const record = (msg, failed) => attempt(() => onOp(msg, failed));

  const accepts = (candidate) => timingSafeEqual(digest(candidate), expected);

  const wants = {
    chat: (conn, event) => conn.watches.has(event.chat) || conn.tails.has(event.chat),
    usage: (conn) => conn.usage,
    quota: (conn, event) => conn.quotas.has(event.harness),
    all: () => true,
  };

  function accept(client, { transport = "unknown" } = {}) {
    counter += 1;
    const conn = {
      id: counter,
      transport,
      name: null,
      ready: false,
      proved: false,
      heard: 0,
      closed: false,
      usage: false,
      quotas: new Map(),
      watches: new Set(),
      tails: new Set(),
      queue: Promise.resolve(),
      timer: null,
      onLogin: noop,
    };

    conn.send = (event) => {
      if (conn.closed) return false;
      if (attempt(() => client.send(event))) return true;
      conn.close();
      return false;
    };

    conn.close = () => {
      if (conn.closed) return;
      conn.closed = true;
      clearTimeout(conn.timer);
      conns.delete(conn);
      attempt(() => client.close());
      if (conn.ready) onDisconnect(conn);
    };

    conn.reject = (code, message, req) => {
      if (conn.ready || rejections()) record({ op: "hello" }, { code });
      conn.send(withReq({ ev: "err", code, message }, req));
      conn.close();
    };

    conn.oversize = () => conn.reject("too_large", `message over ${maxLine} bytes`);

    function prove({ nonce }) {
      const wellFormed = typeof nonce === "string" && NONCE.test(nonce);
      if (conn.proved || conn.transport !== "tcp" || !wellFormed) return conn.close();
      conn.proved = true;
      return conn.send({ ev: "proof", proof: listenerProof(token, nonce) });
    }

    async function greet(parsed) {
      const msg = parsed.value;
      if (!parsed.ok) return conn.reject("bad_args", "not JSON");
      if (msg?.op === "prove") return prove(msg);
      if (msg?.op !== "hello") return conn.reject("bad_args", "expected hello first");
      const invalid = validateOp(msg);
      if (invalid) return conn.reject(invalid.code, invalid.message);
      if (msg.v !== PROTOCOL_VERSION)
        return conn.reject("bad_args", `unsupported protocol version ${msg.v}`);
      if (!accepts(msg.token)) return conn.reject("bad_token", "bad token");
      clearTimeout(conn.timer);
      conn.onLogin();
      conn.name = msg.client;
      let fields;
      try {
        fields = await hello(conn);
      } catch (error) {
        return conn.reject("engine", failure(error).message);
      }
      if (conn.closed) return undefined;
      conn.ready = true;
      const proof = typeof msg.nonce === "string" ? { proof: helloProof(token, msg.nonce) } : {};
      conn.send({ ...fields, ...proof, ev: "hello", v: PROTOCOL_VERSION });
      return onHello(conn);
    }

    async function dispatch(parsed) {
      const msg = parsed.value;
      const req = numberOr(msg?.req, undefined);
      const reply = (event) => {
        if (event.ev === "err") record(msg, event);
        return conn.send(withReq(event, req));
      };
      if (!parsed.ok) return reply({ ev: "err", code: "bad_args", message: "not JSON" });
      if (msg?.op === "hello")
        return reply({ ev: "err", code: "bad_args", message: "already said hello" });
      const invalid = validateOp(msg);
      if (invalid) return reply({ ev: "err", code: invalid.code, message: invalid.message });
      const handler = handlers[msg.op] ?? DEFAULT_HANDLERS[msg.op];
      if (!handler)
        return reply({ ev: "err", code: "engine", message: `op ${msg.op} is not available` });
      const undo = claim(conn, msg);
      let fields;
      try {
        fields = await handler({ msg, conn, hub });
      } catch (error) {
        undo();
        return reply({ ev: "err", ...failure(error) });
      }
      record(msg, null);
      if (req === undefined) return undefined;
      return conn.send({ ...fields, ev: "ok", req });
    }

    async function handle(parsed) {
      if (conn.closed) return undefined;
      if (conn.ready) return dispatch(parsed);
      return greet(parsed);
    }

    const lanes = createLanes();

    const settle = (parsed) =>
      handle(parsed).catch((error) => conn.reject("engine", failure(error).message));

    const enqueue = (parsed) => {
      conn.heard = Date.now();
      if (!conn.ready) {
        conn.queue = conn.queue.then(() => settle(parsed));
        return;
      }
      lanes.submit(parsed.ok ? parsed.value : null, conn.queue, () => settle(parsed));
    };

    conn.message = (text) => {
      if (conn.closed) return;
      if (Buffer.byteLength(text) > maxLine) {
        conn.oversize();
        return;
      }
      enqueue(parse(text));
    };

    conn.receive = (value) => {
      if (!conn.closed) enqueue({ ok: true, value });
    };

    conn.timer = setTimeout(
      () => conn.reject("hello_timeout", `no hello within ${helloMs} ms`),
      helloMs
    );
    conn.timer.unref();
    conns.add(conn);
    return conn;
  }

  function admit(client, helloMessage, meta) {
    const conn = accept(client, meta);
    conn.receive({ ...helloMessage, token });
    return conn;
  }

  const clients = () => [...conns].filter((conn) => conn.ready);

  function deliver(event, wanted) {
    let sent = 0;
    for (const conn of clients()) {
      if (wanted(conn, event) && conn.send(event)) sent += 1;
    }
    return sent;
  }

  const hub = {
    accept,
    admit,
    clients,
    count: () => clients().length,
    broadcast: (event) => deliver(event, wants.all),
    publish: (event) => deliver(event, wants[ROUTES[event.ev] ?? "all"]),
    watchers: (chat) => clients().filter((conn) => conn.watches.has(chat)),
    tailers: (key) => clients().filter((conn) => conn.tails.has(key)),
    usageWatchers: () => clients().filter((conn) => conn.usage),
    quotaWatchers: (harness) => clients().filter((conn) => conn.quotas.has(harness)),
    close: () => {
      for (const conn of [...conns]) conn.close();
    },
  };
  return hub;
}

export function createSplitter({ maxLine = LIMITS.LINE_BYTES, onLine, onOversize }) {
  let pending = [];
  let size = 0;
  let dead = false;

  function overflow() {
    dead = true;
    pending = [];
    size = 0;
    onOversize();
  }

  function push(chunk) {
    if (dead) return;
    let start = 0;
    let index = chunk.indexOf(NEWLINE, start);
    while (index !== -1) {
      if (size + (index - start) > maxLine) return overflow();
      const line = Buffer.concat([...pending, chunk.subarray(start, index)]);
      pending = [];
      size = 0;
      start = index + 1;
      onLine(line.toString("utf8").replace(/\r$/, ""));
      index = chunk.indexOf(NEWLINE, start);
    }
    const rest = chunk.subarray(start);
    if (size + rest.length > maxLine) return overflow();
    if (rest.length > 0) {
      pending.push(rest);
      size += rest.length;
    }
    return undefined;
  }

  return { push };
}

function tcpClient(socket) {
  return {
    send(event) {
      if (socket.destroyed) throw new Error("socket closed");
      if (socket.writableLength > MAX_BUFFERED_BYTES) {
        socket.destroy();
        throw new Error("client too slow");
      }
      socket.write(`${JSON.stringify(event)}\n`);
    },
    close() {
      socket.end();
      const timer = setTimeout(() => socket.destroy(), CLOSE_GRACE_MS);
      timer.unref();
      socket.once("close", () => clearTimeout(timer));
    },
  };
}

export function listenTcp(
  hub,
  {
    host = LOOPBACK,
    port = 0,
    maxLine = LIMITS.LINE_BYTES,
    maxConnections = MAX_CONNECTIONS,
    maxPending = PENDING_MAX,
  } = {}
) {
  if (host !== LOOPBACK)
    return Promise.reject(new Error(`refusing to bind ${host}: loopback only`));
  const sockets = new Set();
  const pending = createSlots(maxPending);

  const server = net.createServer({ noDelay: true }, (socket) => {
    sockets.add(socket);
    const conn = hub.accept(tcpClient(socket), { transport: "tcp" });
    const leave = pending.enter(() => {
      conn.close();
      socket.destroy();
    });
    conn.onLogin = leave;
    const splitter = createSplitter({
      maxLine,
      onLine: (text) => {
        if (text.trim() !== "") conn.message(text);
      },
      onOversize: () => conn.oversize(),
    });
    socket.on("data", splitter.push);
    socket.on("error", noop);
    socket.on("close", () => {
      sockets.delete(socket);
      leave();
      conn.close();
    });
  });
  server.maxConnections = maxConnections;

  function close() {
    return new Promise((resolve) => {
      server.close(() => {
        clearTimeout(timer);
        resolve();
      });
      for (const socket of sockets) socket.end();
      const timer = setTimeout(() => {
        for (const socket of sockets) socket.destroy();
      }, CLOSE_GRACE_MS);
      timer.unref();
    });
  }

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen({ host, port }, () => {
      server.off("error", reject);
      resolve({ host, port: server.address().port, close });
    });
  });
}
