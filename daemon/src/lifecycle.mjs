import { randomBytes, timingSafeEqual } from "node:crypto";
import net from "node:net";
import { runsAsEngine } from "./engine-process.mjs";
import { takeLock } from "./lock.mjs";
import { LOOPBACK, listenerProof } from "./server.mjs";

export const SIGNALS = Object.freeze(["SIGTERM", "SIGINT", "SIGHUP"]);

const REPLY_CHARS = 4096;
const LOCK_FILE = "engine.lock";
const LOCK_POLL_MS = 100;
const LOCK_WAIT_MS = 6000;

/** @type {(...args: any[]) => any} */
const noop = () => {};

export class AlreadyRunning extends Error {
  constructor(record) {
    super(`pokecoded already running (pid ${record.pid}, port ${record.port})`);
    this.name = "AlreadyRunning";
    this.record = record;
  }
}

export function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

function isProof(line, token, nonce) {
  try {
    const { ev, proof } = JSON.parse(line);
    const expected = Buffer.from(listenerProof(token, nonce));
    const given = Buffer.from(String(proof));
    return ev === "proof" && given.length === expected.length && timingSafeEqual(given, expected);
  } catch {
    return false;
  }
}

export function probeDaemon({ port, token }, { timeoutMs = 1000, host = LOOPBACK } = {}) {
  return new Promise((resolve) => {
    const nonce = randomBytes(16).toString("hex");
    const socket = net.connect({ host, port });
    let buffer = "";
    const timer = setTimeout(() => finish(false), timeoutMs);

    function finish(answered) {
      clearTimeout(timer);
      socket.destroy();
      resolve(answered);
    }

    socket.on("connect", () => socket.write(`${JSON.stringify({ op: "prove", nonce })}\n`));
    socket.on("data", (chunk) => {
      buffer += chunk;
      const end = buffer.indexOf("\n");
      if (end !== -1) return finish(isProof(buffer.slice(0, end), token, nonce));
      if (buffer.length > REPLY_CHARS) finish(false);
    });
    socket.on("error", () => finish(false));
    socket.on("close", () => finish(false));
  });
}

function everyMs(action, ms) {
  const timer = setInterval(action, ms);
  timer.unref();
  return () => clearInterval(timer);
}

function deadline(ms) {
  let timer;
  const promise = new Promise((resolve) => {
    timer = setTimeout(resolve, ms);
    timer.unref();
  });
  return { promise, cancel: () => clearTimeout(timer) };
}

export function createLifecycle({
  state,
  idleMs,
  pid = process.pid,
  now = Date.now,
  clientCount = () => 0,
  checkMs = 30_000,
  graceMs = 5000,
  schedule = everyMs,
  signals = process,
  exit = (code) => process.exit(code),
  probe = probeDaemon,
  alive = pidAlive,
  runs = runsAsEngine,
  log = noop,
  lock = takeLock,
  lockWaitMs = LOCK_WAIT_MS,
}) {
  const busy = [];
  const closers = [];
  const hooks = new Map();
  let idleSince = null;
  let cancelSchedule = noop;
  let stopping = null;
  let unlock = noop;

  async function takeOver() {
    await state.ensure();
    const until = Date.now() + lockWaitMs;
    for (;;) {
      const release = lock(state.pathOf(LOCK_FILE));
      if (release !== null) return release;
      const record = await state.readDaemon();
      const running = record !== null && alive(record.pid);
      if (running || Date.now() >= until)
        throw new AlreadyRunning(record ?? { pid: null, port: null });
      await new Promise((resolve) => setTimeout(resolve, LOCK_POLL_MS));
    }
  }

  async function acquire() {
    unlock = await takeOver();
    const record = await state.readDaemon();
    if (record === null || record.pid === pid || !alive(record.pid)) return;
    if (!(await probe(record)) && !(await runs(record))) return;
    unlock();
    throw new AlreadyRunning(record);
  }

  function publish(fields) {
    return state.writeDaemon({ ...fields, proves: 1, pid, started: now() });
  }

  const unpublish = () => state.removeDaemon(pid);

  function addBusy(isBusy) {
    busy.push(isBusy);
  }

  function onShutdown(close) {
    closers.push(close);
  }

  async function runClosers(reason) {
    for (const close of [...closers].reverse()) {
      try {
        await close(reason);
      } catch (error) {
        log(`shutdown step failed: ${error.message}`);
      }
    }
  }

  async function finish(reason) {
    cancelSchedule();
    for (const [signal, hook] of hooks) signals.off(signal, hook);
    hooks.clear();
    const limit = deadline(graceMs);
    await Promise.race([runClosers(reason), limit.promise]);
    limit.cancel();
    try {
      await unpublish();
      await state.flush();
    } catch (error) {
      log(`state cleanup failed: ${error.message}`);
    }
    unlock();
    exit(0);
    return reason;
  }

  function shutdown(reason = "requested") {
    if (stopping === null) stopping = finish(reason);
    return stopping;
  }

  function check() {
    if (stopping !== null) return false;
    const quiet = clientCount() === 0 && !busy.some((isBusy) => isBusy());
    if (!quiet) {
      idleSince = null;
      return false;
    }
    if (idleSince === null) idleSince = now();
    if (now() - idleSince < idleMs) return false;
    shutdown("idle");
    return true;
  }

  function watch() {
    for (const signal of SIGNALS) {
      const hook = () => shutdown(signal);
      hooks.set(signal, hook);
      signals.on(signal, hook);
    }
    cancelSchedule = schedule(check, checkMs);
    check();
  }

  return { acquire, publish, unpublish, addBusy, onShutdown, shutdown, check, watch };
}
