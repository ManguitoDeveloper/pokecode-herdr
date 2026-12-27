import { watch, appendFileSync, mkdirSync, rmSync, rmdirSync } from "node:fs";
import { readFile, readdir, stat, unlink } from "node:fs/promises";
import { timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import { LIMITS, PROTOCOL_VERSION, validateOp } from "./protocol.mjs";

const CLIENT_NAME = /^[A-Za-z0-9_-]{1,64}$/;
const OP_FILE = /^(\d{1,15})\.json$/;
const PARTIAL_MS = 1000;
/** @type {(...args: any[]) => any} */
const noop = () => {};

const attempt = (action) => {
  try {
    action();
  } catch {
    return false;
  }
  return true;
};

function sameToken(given, expected) {
  if (typeof given !== "string") return false;
  const left = Buffer.from(given);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function checkHello(message, token) {
  const invalid = validateOp(message);
  if (invalid) return invalid;
  if (message.op !== "hello") return { code: "bad_args", message: "expected hello" };
  if (!sameToken(message.token, token)) return { code: "bad_token", message: "bad token" };
  if (message.v !== PROTOCOL_VERSION) return { code: "bad_args", message: "unsupported version" };
  return null;
}

export function withoutToken(message) {
  const copy = { ...message };
  delete copy.token;
  return copy;
}

export function errorEvent(problem, request) {
  const event = { ev: "err", code: problem.code, message: problem.message };
  if (typeof request?.req === "number") event.req = request.req;
  return event;
}

export function frameEvent(event, limit = LIMITS.LINE_BYTES) {
  const text = JSON.stringify(event);
  if (Buffer.byteLength(text) <= limit) return text;
  return JSON.stringify(
    errorEvent({ code: "too_large", message: "event exceeds the line limit" }, event)
  );
}

export function dispatch(handler, client, message) {
  const failed = () =>
    client.send(errorEvent({ code: "engine", message: "handler failed" }, message));
  try {
    Promise.resolve(handler(client, message)).catch(failed);
  } catch {
    failed();
  }
}

function openSink(dir, { segmentBytes, keep }) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const state = { n: 1, size: 0 };
  return {
    append(line) {
      const bytes = Buffer.byteLength(line);
      if (state.size > 0 && state.size + bytes > segmentBytes) {
        state.n += 1;
        state.size = 0;
        rmSync(join(dir, `seg-${state.n - keep}.ndjson`), { force: true });
      }
      appendFileSync(join(dir, `seg-${state.n}.ndjson`), line, { mode: 0o600 });
      state.size += bytes;
    },
  };
}

export function startSegmentsTransport({
  token,
  wireDir,
  inboxDir,
  onConnect,
  onMessage,
  onClose = noop,
  pollMs = 250,
  idleMs = 600000,
  segmentBytes = 524288,
  keep = 4,
  now = Date.now,
}) {
  rmSync(wireDir, { recursive: true, force: true });
  mkdirSync(wireDir, { recursive: true, mode: 0o700 });
  mkdirSync(inboxDir, { recursive: true, mode: 0o700 });

  const entries = new Map();
  let closed = false;
  let running = null;
  let again = false;

  const entryFor = (name) => {
    let entry = entries.get(name);
    if (!entry) {
      entry = {
        name,
        sink: openSink(join(wireDir, name), { segmentBytes, keep }),
        client: null,
        lastAt: now(),
      };
      entries.set(name, entry);
    }
    return entry;
  };

  const release = (entry, client) => {
    if (entry.client !== client) return;
    entry.client = null;
    onClose(client);
  };

  const emit = (entry, event) => {
    try {
      entry.sink.append(`${frameEvent(event, LIMITS.LINE_BYTES - 1)}\n`);
    } catch {
      if (entry.client) release(entry, entry.client);
    }
  };

  const makeClient = (entry) => {
    const client = {
      id: entry.name,
      transport: "files",
      send(event) {
        if (entry.client !== client) return false;
        emit(entry, event);
        return true;
      },
      close() {
        release(entry, client);
      },
    };
    return client;
  };

  const connect = (entry, message) => {
    const problem = checkHello(message, token);
    if (problem) {
      emit(entry, errorEvent(problem, message));
      return;
    }
    if (entry.client) release(entry, entry.client);
    entry.client = makeClient(entry);
    dispatch(onConnect, entry.client, withoutToken(message));
  };

  const accept = (entry, message) => {
    entry.lastAt = now();
    if (!entry.client || message?.op === "hello") {
      connect(entry, message);
      return;
    }
    if (!sameToken(message?.token, token)) {
      emit(entry, errorEvent({ code: "bad_token", message: "bad token" }, message));
      return;
    }
    dispatch(onMessage, entry.client, withoutToken(message));
  };

  const readOp = async (path) => {
    let info;
    let text;
    try {
      info = await stat(path);
      if (info.size <= LIMITS.LINE_BYTES) text = await readFile(path, "utf8");
    } catch {
      return { gone: true };
    }
    if (text === undefined) {
      await unlink(path).catch(noop);
      return { problem: { code: "too_large", message: "op file exceeds the line limit" } };
    }
    try {
      const message = JSON.parse(text);
      await unlink(path).catch(noop);
      return { message };
    } catch {
      if (Date.now() - info.mtimeMs < PARTIAL_MS) return { wait: true };
      await unlink(path).catch(noop);
      return { problem: { code: "bad_args", message: "op file is not valid JSON" } };
    }
  };

  const drain = async (name) => {
    const dir = join(inboxDir, name);
    let files;
    try {
      files = await readdir(dir);
    } catch {
      return;
    }
    const ops = files
      .map((file) => OP_FILE.exec(file))
      .filter(Boolean)
      .sort((a, b) => Number(a[1]) - Number(b[1]));
    for (const [file] of ops) {
      if (closed) return;
      const outcome = await readOp(join(dir, file));
      if (outcome.wait) return;
      if (outcome.problem) emit(entryFor(name), errorEvent(outcome.problem));
      if (outcome.message !== undefined) accept(entryFor(name), outcome.message);
    }
  };

  const discard = (entry) => {
    if (entry.client) release(entry, entry.client);
    entries.delete(entry.name);
    rmSync(join(wireDir, entry.name), { recursive: true, force: true });
    attempt(() => rmdirSync(join(inboxDir, entry.name)));
  };

  const expire = () => {
    const limit = now() - idleMs;
    for (const entry of [...entries.values()]) {
      if (entry.lastAt < limit) discard(entry);
    }
  };

  const pass = async () => {
    let listing;
    try {
      listing = await readdir(inboxDir, { withFileTypes: true });
    } catch {
      listing = [];
    }
    for (const item of listing) {
      if (item.isDirectory() && CLIENT_NAME.test(item.name)) await drain(item.name);
    }
    expire();
  };

  const scan = () => {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await pass();
      } while (again && !closed);
    })().finally(() => {
      running = null;
    });
    return running;
  };

  const watcher = watch(inboxDir, { recursive: true }, () => {
    scan();
  });
  watcher.on("error", noop);
  const timer = setInterval(scan, pollMs);
  timer.unref();
  scan();

  const close = async () => {
    closed = true;
    clearInterval(timer);
    watcher.close();
    await running;
    for (const entry of entries.values()) {
      if (entry.client) release(entry, entry.client);
    }
    entries.clear();
  };

  return { wireDir, inboxDir, scan, close };
}
