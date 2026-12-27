import net from "node:net";
import { PROTOCOL_VERSION } from "./protocol.mjs";
import { LOOPBACK } from "./server.mjs";

export const SIGNALS = Object.freeze(["SIGTERM", "SIGINT", "SIGHUP"]);

const PROBE_REPLIES = ["hello", "err"];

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

function isDaemonReply(line) {
  try {
    return PROBE_REPLIES.includes(JSON.parse(line).ev);
  } catch {
    return false;
  }
}

export function probeDaemon({ port, token }, { timeoutMs = 1000, host = LOOPBACK } = {}) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    let buffer = "";
    const timer = setTimeout(() => finish(false), timeoutMs);

    function finish(answered) {
      clearTimeout(timer);
      socket.destroy();
      resolve(answered);
    }

    socket.on("connect", () => {
      socket.write(
        `${JSON.stringify({ op: "hello", v: PROTOCOL_VERSION, token, client: "pokecoded-probe" })}\n`
      );
    });
    socket.on("data", (chunk) => {
      buffer += chunk;
      const end = buffer.indexOf("\n");
      if (end !== -1) finish(isDaemonReply(buffer.slice(0, end)));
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
  log = noop,
}) {
  const busy = [];
  const closers = [];
  const hooks = new Map();
  let idleSince = null;
  let cancelSchedule = noop;
  let stopping = null;

  async function acquire() {
    const record = await state.readDaemon();
    if (record === null || record.pid === pid || !alive(record.pid)) return;
    if (await probe(record)) throw new AlreadyRunning(record);
  }

  function publish(fields) {
    return state.writeDaemon({ ...fields, pid, started: now() });
  }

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
      await state.removeDaemon(pid);
      await state.flush();
    } catch (error) {
      log(`state cleanup failed: ${error.message}`);
    }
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

  return { acquire, publish, addBusy, onShutdown, shutdown, check, watch };
}
