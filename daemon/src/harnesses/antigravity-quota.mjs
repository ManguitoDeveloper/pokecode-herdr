import { readFileSync } from "node:fs";
import { validateEvent } from "../protocol.mjs";
import { writeJsonAtomic } from "../usagescan.mjs";
import { isObject } from "./antigravity-lines.mjs";
import { distinctIds, isResetTime, isWindowId, readUsage } from "./antigravity-usage.mjs";

const HARNESS = "antigravity";
const MINUTE = 60_000;
const CONFIRM_MS = 30 * MINUTE;
const EVERY_BY_MODE = { off: null, live: 15 * MINUTE, page: 5 * MINUTE };

function schedule(run, ms) {
  const timer = setTimeout(run, ms);
  timer.unref();
  return () => clearTimeout(timer);
}

const DEFAULTS = {
  env: process.env,
  now: Date.now,
  schedule,
  minGapMs: MINUTE,
  backoffMaxMs: 30 * MINUTE,
  onEntry: () => {},
  onError: () => {},
};

const isWindow = (window) =>
  isObject(window) &&
  isWindowId(window.key) &&
  typeof window.label === "string" &&
  typeof window.pct === "number" &&
  isResetTime(window.resetsAt);

function entryOf({ windows, status, at, asOf }) {
  return {
    harness: HARNESS,
    windows: windows.map(({ key, label, pct, resetsAt }) => ({ key, label, pct, resetsAt })),
    status,
    at,
    ...(typeof asOf === "number" ? { asOf } : {}),
  };
}

function load(file) {
  let stored;
  try {
    stored = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (stored?.harness !== HARNESS || !Array.isArray(stored.windows)) return null;
  if (!stored.windows.every(isWindow) || !distinctIds(stored.windows)) return null;
  const entry = entryOf(stored);
  return validateEvent({ ev: "quota", ...entry }) === null ? entry : null;
}

const newsKey = ({ status, windows }) =>
  JSON.stringify([
    status,
    windows.map(({ key, label, pct, resetsAt }) => [key, label, pct, pct === 0 ? null : resetsAt]),
  ]);

const statusOf = (windows) =>
  windows.some((window) => window.pct >= 100) ? "rejected" : "allowed";

export function createAntigravityQuota(options) {
  const config = { ...DEFAULTS, ...options };
  const read =
    options.read ?? ((signal) => readUsage({ binary: config.binary, env: config.env, signal }));
  const abort = new AbortController();
  let entry = load(config.file);
  let mode = "off";
  let wanted = false;
  let lastAt = entry ? Math.min(entry.at, config.now()) : -Infinity;
  let nextAt = entry ? lastAt + config.minGapMs : 0;
  let told = entry?.asOf;
  let failures = 0;
  let inflight = null;
  let cancel = null;
  let stopped = false;

  function followClock() {
    const now = config.now();
    if (lastAt <= now) return;
    lastAt = now;
    nextAt = now + config.minGapMs;
    told = -Infinity;
  }

  function keep(next) {
    if (stopped) return;
    const news =
      entry === null || newsKey(entry) !== newsKey(next) || next.asOf - told >= CONFIRM_MS;
    entry = next;
    try {
      writeJsonAtomic(config.file, next);
    } catch {
      config.onError(new Error("the quota answer could not be saved"));
    }
    if (!news) return;
    told = next.asOf;
    config.onEntry(next);
  }

  function succeeded(windows) {
    failures = 0;
    const at = config.now();
    keep(entryOf({ windows, status: statusOf(windows), at, asOf: at }));
    return true;
  }

  function failed(error) {
    nextAt = config.now() + Math.min(config.backoffMaxMs, config.minGapMs * 2 ** failures);
    failures += 1;
    if (stopped) return false;
    config.onError(error);
    const known = { windows: entry?.windows ?? [], asOf: entry?.asOf };
    keep(entryOf({ ...known, status: "unavailable", at: config.now() }));
    return false;
  }

  function arm() {
    cancel?.();
    cancel = null;
    const every = EVERY_BY_MODE[mode];
    if (stopped || every === null || inflight !== null) return;
    followClock();
    const due = wanted ? nextAt : Math.max(nextAt, lastAt + every);
    cancel = config.schedule(run, Math.max(0, due - config.now()));
  }

  function run() {
    if (stopped) return Promise.resolve(false);
    followClock();
    lastAt = config.now();
    nextAt = lastAt + config.minGapMs;
    inflight = read(abort.signal)
      .then(succeeded, failed)
      .finally(() => {
        inflight = null;
        wanted = false;
        arm();
      });
    return inflight;
  }

  return {
    refresh() {
      if (inflight !== null) return inflight;
      followClock();
      if (config.now() < nextAt) return Promise.resolve(false);
      return run();
    },
    watch(on, { page = false } = {}) {
      let next = "off";
      if (on === true) next = page ? "page" : "live";
      if (next === mode) return;
      mode = next;
      wanted = next === "page";
      arm();
    },
    entry: () => entry,
    busy: () => inflight !== null,
    state: () => ({ failures, nextAt }),
    stop() {
      stopped = true;
      cancel?.();
      abort.abort();
    },
  };
}
