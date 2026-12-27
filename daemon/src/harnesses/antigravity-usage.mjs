import { accessSync, constants, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import { FRACTION, toEpochMs, toPct } from "../limits.mjs";
import { agyEnv, runAgy } from "./agy-run.mjs";
import { isObject } from "./antigravity-lines.mjs";

const ARGS = Object.freeze(["usage", "--json"]);
const TIMEOUT_MS = 5000;
const MAX_BYTES = 262144;
const MAX_WINDOWS = 12;
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
const MAX_TIME = 8.64e15;
const WORLD_WRITE = 0o002;
const NAME = /^[\w .,&()+/-]{1,60}$/;
const SPAN_BY_WINDOW = { weekly: "7 d", "5h": "5 h" };
const UNREADABLE = "agy usage printed an unreadable answer";

export const isWindowId = (id) => typeof id === "string" && ID.test(id);

export const isResetTime = (time) =>
  time === null || (typeof time === "number" && time <= MAX_TIME);

export const distinctIds = (windows) =>
  new Set(windows.map((window) => window.key)).size === windows.length;

const openToAll = (path) => (statSync(path).mode & WORLD_WRITE) !== 0;

function isRunnable(path) {
  if (typeof path !== "string" || !isAbsolute(path)) return false;
  try {
    accessSync(path, constants.X_OK);
    const places = [path, dirname(path), dirname(realpathSync(path))];
    return statSync(path).isFile() && !places.some(openToAll);
  } catch {
    return false;
  }
}

const knownPaths = (home) => [
  join(home, ".local", "bin", "agy"),
  "/opt/homebrew/bin/agy",
  "/usr/local/bin/agy",
];

/** @param {{ configured?: string, path?: string, home?: string, known?: string[] }} [options] */
export function findAgy({
  configured,
  path = "",
  home = homedir(),
  known = knownPaths(home),
} = {}) {
  if (configured !== undefined) return isRunnable(configured) ? configured : null;
  const onPath = path
    .split(delimiter)
    .filter(isAbsolute)
    .map((folder) => join(folder, "agy"));
  return [...onPath, ...known].find(isRunnable) ?? null;
}

function need(condition) {
  if (!condition) throw new Error(UNREADABLE);
}

function windowOf(group, bucket) {
  need(isObject(bucket) && isWindowId(bucket.id));
  need(Object.hasOwn(SPAN_BY_WINDOW, bucket.window));
  const left = bucket.remaining_fraction;
  need(typeof left === "number" && left >= 0 && left <= 1);
  const resetsAt = bucket.reset_time === undefined ? null : toEpochMs(bucket.reset_time);
  need(bucket.reset_time === undefined || resetsAt !== null);
  need(isResetTime(resetsAt));
  return {
    key: bucket.id,
    label: `${SPAN_BY_WINDOW[bucket.window]} ${group}`,
    pct: toPct(1 - left, FRACTION),
    resetsAt,
  };
}

function windowsOf(group) {
  need(isObject(group) && typeof group.name === "string" && NAME.test(group.name));
  need(Array.isArray(group.buckets) && group.buckets.length > 0);
  return group.buckets.map((bucket) => windowOf(group.name, bucket));
}

function answerOf(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(UNREADABLE);
  }
}

export function parseUsage(text) {
  const answer = answerOf(text);
  need(answer?.status === "SUCCESS" && answer.command?.name === "usage");
  const groups = answer.command.data?.groups;
  need(Array.isArray(groups) && groups.length > 0);
  const windows = groups.flatMap(windowsOf);
  need(windows.length <= MAX_WINDOWS && distinctIds(windows));
  return windows;
}

/** @param {{ binary: string, env: Record<string, string>, signal?: AbortSignal, timeoutMs?: number }} options */
export async function readUsage({ binary, env, signal, timeoutMs = TIMEOUT_MS }) {
  const options = { label: "agy usage", env: agyEnv(env), signal, timeoutMs, maxBytes: MAX_BYTES };
  return parseUsage(await runAgy(binary, ARGS, { ...options, cwd: options.env.HOME }));
}
