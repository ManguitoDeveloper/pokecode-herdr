import { createClock } from "../clock/clock.js";
import { timerInventory } from "../clock/timers.js";
import { writeHidden } from "./hidden.js";

export const STATS_FILE = ".pokecode-stats.json";
export const STATS_MS = 5000;

const counts = new Map();
const gauges = new Map();
let execs = 0;
let watches = 0;
let switchedAt = null;
let enabled = false;
let clock = createClock();

export function setStats(on, source = createClock()) {
  enabled = on === true;
  clock = source;
  counts.clear();
  gauges.clear();
  execs = 0;
  watches = 0;
  switchedAt = null;
}

export function bump(name, by = 1) {
  if (!enabled) return;
  counts.set(name, (counts.get(name) ?? 0) + by);
}

export function timed(name, build) {
  if (!enabled) return build();
  const started = clock.now();
  const out = build();
  bump(name);
  bump(`${name}.ms`, clock.now() - started);
  return out;
}

export function noteExec() {
  execs += 1;
}

export function noteWatch() {
  watches += 1;
}

export function gauge(name, value) {
  if (enabled) gauges.set(name, value);
}

export function markSwitch() {
  if (enabled) switchedAt = clock.now();
}

/** @param {() => boolean} ready */
export function settleSwitch(ready) {
  if (switchedAt === null || !ready()) return;
  gauge("tab.switch.ms", clock.now() - switchedAt);
  switchedAt = null;
}

export function takeProbe() {
  const probe = { timers: timerInventory(), execs, watches, ...Object.fromEntries(gauges) };
  execs = 0;
  watches = 0;
  return probe;
}

export function takeStats(ms) {
  const seconds = ms / 1000;
  const rates = {};
  for (const [name, value] of [...counts].sort((a, b) => a[0].localeCompare(b[0])))
    rates[name] = Math.round((value / seconds) * 10) / 10;
  counts.clear();
  return rates;
}

export function statsText(rates, at, probe = {}) {
  return `${JSON.stringify({ at, perSecond: rates, ...probe })}\n`;
}

export function startStats(timers, path, now = clock.now) {
  if (!enabled) return null;
  let last = now();
  let known = null;
  return timers.every({ name: "stats.write", ms: STATS_MS, hidden: "keep" }, () => {
    const at = now();
    const text = statsText(takeStats(at - last), at, takeProbe());
    last = at;
    const before = known;
    known = text;
    writeHidden(path, text, before);
  });
}
