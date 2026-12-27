import { spawn as nodeSpawn } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { DEFAULT_ROOT, addTokens, emptyIndex, emptyTokens, parseIndex } from "./usagescan.mjs";

const SCAN_SCRIPT = fileURLToPath(new URL("./usagescan.mjs", import.meta.url));
const INDEX_NAME = "usage-index.json";
const NICE_LEVEL = "10";
const SCAN_HEAP_FLAG = "--max-old-space-size=96";
const INDEXING_MIN_FILES = 20;
const STDERR_TAIL = 2000;

const DEFAULTS = {
  root: DEFAULT_ROOT,
  days: 30,
  scanEveryMs: 60000,
  cardScanEveryMs: 300000,
  debounceMs: 10000,
  emitEveryMs: 5000,
  chats: () => [],
  emit: () => {},
  onError: () => {},
  spawn: nodeSpawn,
  now: () => Date.now(),
};

function daysOf(index) {
  return Object.keys(index.days)
    .sort()
    .map((day) => {
      const { models, sessions } = index.days[day];
      const tokens = Object.values(models).reduce(
        (sum, model) => addTokens(sum, model),
        emptyTokens()
      );
      return { day, tokens, byModel: models, sessions };
    });
}

function chatsOf(index, chats) {
  const totals = {};
  for (const { chat, sessions } of chats) {
    const found = [...new Set(sessions)]
      .map((id) => index.sessions[id])
      .filter((session) => session !== undefined);
    if (found.length > 0)
      totals[chat] = found.reduce((sum, session) => addTokens(sum, session.tokens), emptyTokens());
  }
  return totals;
}

function progressOf(line) {
  try {
    const progress = JSON.parse(line);
    if (Number.isFinite(progress.done) && Number.isFinite(progress.total)) return progress;
  } catch {
    return null;
  }
  return null;
}

export function createUsage(options) {
  const config = { ...DEFAULTS, ...options };
  const indexFile = join(config.stateDir, INDEX_NAME);
  let cache = { stamp: "", value: emptyIndex() };
  let child = null;
  let rerun = false;
  let stopped = false;
  let indexing = null;
  let lastKey = "";
  let lastEmit = 0;
  let emitTimer = null;
  let debounceTimer = null;
  let periodicTimer = null;
  let periodMs = null;
  let lastScanAt = null;
  let idleWaiters = [];

  function loadIndex() {
    let stamp;
    try {
      const info = statSync(indexFile);
      stamp = `${info.mtimeMs}:${info.size}`;
    } catch {
      cache = { stamp: "", value: emptyIndex() };
      return cache.value;
    }
    if (stamp === cache.stamp) return cache.value;
    try {
      cache = { stamp, value: parseIndex(readFileSync(indexFile, "utf8")) };
    } catch {
      return cache.value;
    }
    return cache.value;
  }

  function snapshot() {
    const index = loadIndex();
    return {
      days: daysOf(index),
      chats: chatsOf(index, config.chats()),
      indexing,
      at: config.now(),
    };
  }

  function publish() {
    if (stopped) return;
    const next = snapshot();
    const key = JSON.stringify([next.days, next.chats, next.indexing]);
    if (key === lastKey) return;
    const since = config.now() - lastEmit;
    const wait = since < 0 ? 0 : config.emitEveryMs - since;
    if (wait > 0) {
      if (emitTimer === null) {
        emitTimer = setTimeout(() => {
          emitTimer = null;
          publish();
        }, wait);
        emitTimer.unref();
      }
      return;
    }
    lastKey = key;
    lastEmit = config.now();
    config.emit({ ev: "usage", ...next });
  }

  function onProgress(line) {
    const progress = progressOf(line);
    if (progress === null) return;
    let next = null;
    if (progress.total >= INDEXING_MIN_FILES && progress.done < progress.total)
      next = { done: progress.done, total: progress.total };
    if (JSON.stringify(next) === JSON.stringify(indexing)) return;
    indexing = next;
    publish();
  }

  function finish(failure) {
    child = null;
    indexing = null;
    if (failure !== null && !stopped) config.onError(failure);
    publish();
    if (rerun && !stopped) {
      rerun = false;
      scan();
      return;
    }
    const waiting = idleWaiters;
    idleWaiters = [];
    for (const resolve of waiting) resolve();
  }

  function scan() {
    if (stopped) return;
    if (child !== null) {
      rerun = true;
      return;
    }
    const args = [
      "-n",
      NICE_LEVEL,
      process.execPath,
      SCAN_HEAP_FLAG,
      SCAN_SCRIPT,
      "--root",
      config.root,
      "--index",
      indexFile,
      "--days",
      String(config.days),
    ];
    lastScanAt = config.now();
    const started = config.spawn("nice", args, { stdio: ["ignore", "pipe", "pipe"] });
    child = started;
    let stderr = "";
    let settled = false;
    const settle = (failure) => {
      if (settled) return;
      settled = true;
      finish(failure);
    };
    createInterface({ input: started.stdout }).on("line", onProgress);
    started.stderr.on("data", (data) => {
      stderr = `${stderr}${data}`.slice(-STDERR_TAIL);
    });
    started.on("error", (error) => settle(error));
    started.on("close", (code) => {
      if (code === 0) settle(null);
      else settle(new Error(`usage scan exited with ${code}: ${stderr.trim()}`));
    });
  }

  function periodFor(on, page) {
    if (on !== true) return null;
    if (page) return config.scanEveryMs;
    return Math.max(config.scanEveryMs, config.cardScanEveryMs);
  }

  function dueIn(every) {
    if (lastScanAt === null) return every;
    return Math.min(every, Math.max(0, lastScanAt + every - config.now()));
  }

  function arm(delay) {
    periodicTimer = setTimeout(() => {
      arm(periodMs);
      scan();
    }, delay);
    periodicTimer.unref();
  }

  function repace(every) {
    if (every === periodMs) return;
    periodMs = every;
    clearTimeout(periodicTimer);
    if (every !== null) arm(dueIn(every));
  }

  return {
    start() {
      scan();
    },
    afterResult() {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(scan, config.debounceMs);
      debounceTimer.unref();
    },
    watch(on, { page = false } = {}) {
      repace(periodFor(on, page));
      if (on !== true) return;
      lastKey = "";
      lastEmit = 0;
      publish();
    },
    snapshot,
    busy: () => child !== null,
    whenIdle: () => {
      if (child === null) return Promise.resolve();
      return new Promise((resolve) => idleWaiters.push(resolve));
    },
    stop() {
      stopped = true;
      clearTimeout(debounceTimer);
      clearTimeout(emitTimer);
      clearTimeout(periodicTimer);
      child?.kill();
    },
  };
}
