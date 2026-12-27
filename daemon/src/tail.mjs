import { watch } from "node:fs";
import { lstat, open, realpath, stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { buildActivity, stopState } from "./activity.mjs";
import { createReaders, readerOf, unknownNotice } from "./harnesses/index.mjs";
import { insideOf } from "./inside.mjs";
import { LIMITS, TAIL_KINDS } from "./protocol.mjs";

const CHUNK_BYTES = 1048576;
const SCAN_BYTES = 8388608;
const MAX_ITEMS = 2000;
const DEFAULT_TURNS = 40;
const EMPTY = Buffer.alloc(0);

export class TailError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export async function resolveTranscript(path, reader) {
  if (typeof path !== "string" || !isAbsolute(path))
    throw new TailError("path", "path must be absolute");
  const real = await realpath(path).catch(() => null);
  if (real === null) throw new TailError("path", "transcript not found");
  const found = await Promise.all(reader.roots().map((root) => insideOf(real, root)));
  const inside = found.find((candidate) => candidate !== null);
  if (inside === undefined) throw new TailError("path", reader.rejections.outside);
  if (!reader.accepts(real, inside)) throw new TailError("path", reader.rejections.name);
  const info = await stat(real);
  if (!info.isFile()) throw new TailError("path", "path is not a regular file");
  return real;
}

async function preferredTranscript(asked, reader) {
  if (!reader.prefer) return asked;
  return resolveTranscript(reader.prefer(asked), reader).catch(() => asked);
}

async function confirmTranscript(real, reader) {
  const present = await lstat(real).then(
    () => true,
    (error) => error.code !== "ENOENT"
  );
  if (present && (await resolveTranscript(real, reader)) !== real)
    throw new TailError("path", "transcript not found");
}

async function readRange(handle, start, end) {
  const buffer = Buffer.allocUnsafe(end - start);
  const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
  return buffer.subarray(0, bytesRead);
}

function splitLines(buffer) {
  const parts = [];
  let start = 0;
  for (let at = buffer.indexOf(10); at !== -1; at = buffer.indexOf(10, start)) {
    parts.push(buffer.subarray(start, at));
    start = at + 1;
  }
  parts.push(buffer.subarray(start));
  return parts;
}

function parseLine(buffer) {
  if (buffer.length === 0 || buffer.length > LIMITS.LINE_BYTES) return null;
  try {
    return JSON.parse(buffer.toString("utf8"));
  } catch {
    return null;
  }
}

export async function completeBoundary(handle, size) {
  let end = size;
  while (end > 0) {
    const start = Math.max(0, end - CHUNK_BYTES);
    const at = (await readRange(handle, start, end)).lastIndexOf(10);
    if (at !== -1) return start + at + 1;
    end = start;
  }
  return 0;
}

export async function lastStop(handle, boundary, stopOf = stopState) {
  let end = boundary;
  let carry = EMPTY;
  while (end > 0 && boundary - end < SCAN_BYTES) {
    const start = Math.max(0, end - CHUNK_BYTES);
    const parts = splitLines(Buffer.concat([await readRange(handle, start, end), carry]));
    carry = start > 0 ? parts.shift() : EMPTY;
    for (let i = parts.length - 1; i >= 0; i -= 1) {
      const line = parseLine(parts[i]);
      const stopped = stopOf(line, null);
      if (stopped !== null) return stopped;
    }
    end = start;
  }
  return false;
}

function createSession(env, { key, reader, real, cwd, kind, turns }) {
  const { emit, pollMs, debounceMs } = env;
  const byId = new Map();
  let items = [];
  let follower = null;
  let handle = null;
  let watcher = null;
  let poller = null;
  let debounce = null;
  let offset = 0;
  let pending = EMPTY;
  let skipping = false;
  let done = false;
  let lastActivity = "";
  let busy = false;
  let again = false;
  let stopped = false;

  const publishActivity = (force) => {
    const activity = buildActivity(items, { cwd, done });
    const text = JSON.stringify(activity);
    if (!force && text === lastActivity) return;
    lastActivity = text;
    emit({ ev: "activity", chat: key, activity });
  };

  const remember = (item) => {
    items.push(item);
    byId.set(item.id, item);
    if (items.length <= MAX_ITEMS) return;
    for (const old of items.splice(0, items.length - MAX_ITEMS)) byId.delete(old.id);
  };

  const apply = (event) => {
    if (event.ev === "item" && !byId.has(event.item.id)) {
      remember(event.item);
      emit({ ev: "item", chat: key, item: event.item });
    }
    const target = event.ev === "patch" ? byId.get(event.id) : undefined;
    if (target) {
      Object.assign(target, event.fields);
      emit({ ev: "patch", chat: key, id: event.id, fields: event.fields });
    }
  };

  const take = (line) => {
    if ((line ?? null) === null) return;
    done = reader.stopState(line, done);
    for (const event of follower.push(line)) apply(event);
  };

  const handleLine = (buffer) => take(parseLine(buffer) ?? reader.unusable?.(buffer));

  const consume = (chunk) => {
    let data = chunk;
    if (skipping) {
      const at = data.indexOf(10);
      if (at === -1) return;
      skipping = false;
      take(reader.unusable?.(null));
      data = data.subarray(at + 1);
    }
    const parts = splitLines(pending.length > 0 ? Buffer.concat([pending, data]) : data);
    pending = parts.pop();
    parts.forEach(handleLine);
    if (pending.length > LIMITS.LINE_BYTES) {
      pending = EMPTY;
      skipping = true;
    }
  };

  const snapshot = async () => {
    if (handle) await handle.close().catch(() => undefined);
    await confirmTranscript(real, reader);
    handle = await open(real, "r");
    const { size } = await handle.stat();
    const boundary = await completeBoundary(handle, size);
    done = await lastStop(handle, boundary, reader.stopState);
    const loaded = await reader.loadHistory(real, { turns });
    if (stopped) return;
    items = [];
    byId.clear();
    loaded.items.forEach(remember);
    follower = reader.createNormalizer({
      key,
      cwd,
      kind,
      items: loaded.items,
      path: real,
      onUnknown: (unknown) => emit(unknownNotice(key, unknown)),
    });
    offset = boundary;
    pending = EMPTY;
    skipping = false;
    emit({ ev: "snapshot", chat: key, items: [...items], more: loaded.more, readOnly: true });
    publishActivity(true);
  };

  const readNew = async () => {
    const info = await stat(real);
    if (info.size < offset) {
      await snapshot();
      return;
    }
    while (offset < info.size && !stopped) {
      const length = Math.min(CHUNK_BYTES, info.size - offset);
      const buffer = Buffer.allocUnsafe(length);
      const { bytesRead } = await handle.read(buffer, 0, length, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
      consume(buffer.subarray(0, bytesRead));
    }
    const settled = (await follower.settle?.()) ?? [];
    if (stopped) return;
    settled.forEach(apply);
    publishActivity(false);
  };

  const stop = () => {
    stopped = true;
    clearTimeout(debounce);
    clearInterval(poller);
    watcher?.close();
    handle?.close().catch(() => undefined);
  };

  const failureText = (error) => {
    if (error instanceof TailError) return `Stopped following the transcript: ${error.message}.`;
    if (error?.code === "ENOENT") return "The transcript file is gone; stopped following it.";
    return "Stopped following the transcript after a read error.";
  };

  const fail = (error) => {
    const text = failureText(error);
    stop();
    env.release(key, session);
    emit({ ev: "notice", level: "warn", chat: key, text });
  };

  const drain = async () => {
    if (stopped) return;
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    try {
      do {
        again = false;
        await readNew();
      } while (again && !stopped);
    } catch (error) {
      fail(error);
    } finally {
      busy = false;
    }
  };

  const schedule = () => {
    clearTimeout(debounce);
    debounce = setTimeout(drain, debounceMs);
    debounce.unref();
  };

  const begin = async () => {
    await snapshot();
    if (stopped) return;
    try {
      watcher = watch(real, { persistent: false }, schedule);
      watcher.on("error", () => undefined);
    } catch {
      watcher = null;
    }
    poller = setInterval(drain, pollMs);
    poller.unref();
  };

  const confirm = async () => {
    try {
      await confirmTranscript(real, reader);
    } catch (error) {
      if (!stopped) fail(error);
      throw error;
    }
  };

  const session = {
    key,
    reader,
    real,
    begin,
    confirm,
    stop,
    get stopped() {
      return stopped;
    },
  };
  return session;
}

export function createTails({
  emit,
  readers = createReaders(),
  maxTails = LIMITS.MAX_TAILS,
  turns = DEFAULT_TURNS,
  debounceMs = 100,
  pollMs = 2000,
}) {
  const active = new Map();
  const env = {
    emit,
    debounceMs,
    pollMs,
    release(key, session) {
      if (active.get(key) === session) active.delete(key);
    },
  };

  const drop = (key) => {
    const session = active.get(key);
    if (!session) return false;
    active.delete(key);
    session.stop();
    return true;
  };

  const evict = () => {
    while (active.size >= maxTails) {
      const [oldest] = active.keys();
      drop(oldest);
      emit({
        ev: "notice",
        level: "info",
        chat: oldest,
        text: "Stopped following this agent to make room for another.",
      });
    }
  };

  const tail = async (op, accepted) => {
    if (!TAIL_KINDS.includes(op.kind))
      throw new TailError("bad_args", "kind must be helper or lead");
    const reader = readerOf(readers, op.harness);
    const real = await preferredTranscript(await resolveTranscript(op.path, reader), reader);
    drop(op.key);
    evict();
    const session = createSession(env, {
      key: op.key,
      reader,
      real,
      cwd: op.cwd,
      kind: op.kind,
      turns: op.turns ?? turns,
    });
    active.set(op.key, session);
    accepted?.();
    try {
      await session.begin();
    } catch {
      drop(op.key);
      emit({ ev: "notice", level: "warn", chat: op.key, text: "Could not read the transcript." });
    }
  };

  const more = async ({ key, before, turns: count }) => {
    const session = active.get(key);
    if (!session) throw new TailError("no_chat", "that transcript is not being followed");
    active.delete(key);
    active.set(key, session);
    await session.confirm();
    const loaded = await session.reader.loadHistory(session.real, { before, turns: count });
    if (session.stopped) return;
    emit({ ev: "page", chat: key, items: loaded.items, more: loaded.more });
  };

  const close = () => {
    for (const key of [...active.keys()]) drop(key);
  };

  return {
    tail,
    untail: drop,
    more,
    has: (key) => active.has(key),
    keys: () => [...active.keys()],
    close,
  };
}
