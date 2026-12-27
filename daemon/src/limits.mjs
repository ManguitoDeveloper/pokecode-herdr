import { createHmac, randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { validateEvent } from "./protocol.mjs";
import { writeJsonAtomic } from "./usagescan.mjs";

const WINDOWS = Object.freeze(["five_hour", "seven_day"]);
export const FRACTION = "fraction";
export const PERCENT = "percent";

const FILE_VERSION = 3;
const KEY_BYTES = 32;
const KEY_HEX = /^[0-9a-f]{64}$/;
export const KEY_FILE = "account.key";
export const ID_VERSION = 2;
const SECONDS_CEILING = 1e11;
const MAX_ACCOUNTS = 8;
const MAX_OTHERS = 6;
const ACCOUNT_ID_LENGTH = 16;
const STATUS_RANK = Object.freeze({ allowed: 0, allowed_warning: 1, rejected: 2 });
const OTHER_LABELS = Object.freeze({
  seven_day_opus: "7 d Opus",
  seven_day_sonnet: "7 d Sonnet",
  seven_day_oauth_apps: "7 d Apps",
  seven_day_cowork: "7 d Cowork",
});
const NORMAL_SEVERITY = "normal";

/** @type {(...args: any[]) => any} */
const noop = () => {};
const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const emptyWindow = () => ({ pct: null, resetsAt: null, status: null });

export function loadAccountKey(dir) {
  const file = `${dir}/${KEY_FILE}`;
  const stored = readKey(file);
  if (stored !== null) return stored;
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const fresh = randomBytes(KEY_BYTES);
  try {
    writeFileSync(file, `${fresh.toString("hex")}\n`, { mode: 0o600, flag: "wx" });
    return fresh;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  const raced = readKey(file);
  if (raced !== null) return raced;
  writeFileSync(file, `${fresh.toString("hex")}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
  return fresh;
}

function readKey(file) {
  let text;
  try {
    text = readFileSync(file, "utf8").trim();
  } catch {
    return null;
  }
  if (!KEY_HEX.test(text)) return null;
  chmodSync(file, 0o600);
  return Buffer.from(text, "hex");
}

export function accountId(info, key) {
  if (!Buffer.isBuffer(key) || key.length === 0) return null;
  const email = typeof info?.email === "string" ? info.email.trim().toLowerCase() : "";
  if (email === "") return null;
  const organization =
    typeof info.organization === "string" ? info.organization.trim().toLowerCase() : "";
  return createHmac("sha256", key)
    .update(`${email}\n${organization}`)
    .digest("hex")
    .slice(0, ACCOUNT_ID_LENGTH);
}

export function toPct(value, unit) {
  const number = Number(value);
  if (
    value === null ||
    value === "" ||
    typeof value === "boolean" ||
    !Number.isFinite(number) ||
    number < 0
  )
    return null;
  if (unit === FRACTION) return Math.min(100, Math.round(number * 100));
  return Math.min(100, Math.round(number));
}

export function toEpochMs(value) {
  if (typeof value === "string") {
    const text = value.trim();
    if (text !== "" && Number.isFinite(Number(text))) return toEpochMs(Number(text));
    const parsed = Date.parse(text);
    if (Number.isNaN(parsed)) return null;
    return parsed;
  }
  if (!Number.isFinite(value) || value <= 0) return null;
  if (value < SECONDS_CEILING) return Math.round(value * 1000);
  return Math.round(value);
}

const statusOf = (value) => (Object.hasOwn(STATUS_RANK, value) ? value : null);

function worstStatus(statuses) {
  return statuses.reduce((worst, status) => {
    if (status === null || status === undefined) return worst;
    if (STATUS_RANK[status] > STATUS_RANK[worst]) return status;
    return worst;
  }, "allowed");
}

function windowOf(source, unit, status = null) {
  if (!plain(source)) return null;
  const pct = toPct(source.utilization, unit);
  const resetsAt = toEpochMs(source.resetsAt ?? source.resets_at);
  if (pct === null && resetsAt === null) return null;
  return { pct, resetsAt, status: statusOf(source.status) ?? status };
}

function severityStatus(window, rows) {
  if (window === null || window.pct === null) return window;
  if (window.pct >= 100) return { ...window, status: "rejected" };
  const row = rows.find((candidate) => toEpochMs(candidate?.resets_at) === window.resetsAt);
  if (row === undefined) return { ...window, status: "allowed" };
  if (typeof row.severity === "string" && row.severity !== NORMAL_SEVERITY)
    return { ...window, status: "allowed_warning" };
  return { ...window, status: "allowed" };
}

const otherEntry = (key, label, window) => ({
  key,
  label,
  pct: window.pct,
  resetsAt: window.resetsAt,
  status: window.status,
});

function usageOthers(limits, rows) {
  const keyed = Object.entries(OTHER_LABELS).map(([key, label]) => [
    key,
    label,
    severityStatus(windowOf(limits[key], PERCENT), rows),
  ]);
  const scoped = (Array.isArray(limits.model_scoped) ? limits.model_scoped : []).map((model) => [
    `model:${model?.display_name}`,
    `7 d ${model?.display_name}`,
    severityStatus(windowOf(model, PERCENT), rows),
  ]);
  return [...keyed, ...scoped]
    .filter(([, , window]) => window !== null)
    .map(([key, label, window]) => otherEntry(key, label, window))
    .slice(0, MAX_OTHERS);
}

function assemble({ account, source, asOf, subscription, windows, others }) {
  const statuses = [
    ...WINDOWS.map((name) => windows[name].status),
    ...others.map((row) => row.status),
  ];
  return {
    account,
    source,
    asOf,
    at: asOf,
    subscription,
    status: worstStatus(statuses),
    five_hour: windows.five_hour,
    seven_day: windows.seven_day,
    others,
  };
}

export function entryFromUsage(response, { account, at }) {
  const limits = response?.rate_limits;
  if (response?.rate_limits_available !== true || !plain(limits) || typeof account !== "string")
    return null;
  const rows = Array.isArray(limits.limits) ? limits.limits : [];
  const windows = Object.fromEntries(
    WINDOWS.map((name) => [
      name,
      severityStatus(windowOf(limits[name], PERCENT), rows) ?? emptyWindow(),
    ])
  );
  const others = usageOthers(limits, rows);
  if (
    WINDOWS.every((name) => windows[name].pct === null && windows[name].resetsAt === null) &&
    others.length === 0
  )
    return null;
  const subscription =
    typeof response.subscription_type === "string" ? response.subscription_type : null;
  return assemble({ account, source: "usage", asOf: at, subscription, windows, others });
}

function eventWindow(info, name) {
  const unified = info.unifiedWindows?.[name];
  if (plain(unified)) return windowOf(unified, FRACTION, statusOf(info.status));
  if (info.rateLimitType === name) return windowOf(info, FRACTION, statusOf(info.status));
  return null;
}

function eventOther(info) {
  const label = OTHER_LABELS[info.rateLimitType];
  if (label === undefined) return null;
  const window = windowOf(info, FRACTION, statusOf(info.status));
  if (window === null) return null;
  return otherEntry(info.rateLimitType, label, window);
}

function mergeOthers(previous, fresh) {
  if (fresh === null) return previous;
  return [...previous.filter((row) => row.key !== fresh.key), fresh].slice(-MAX_OTHERS);
}

export function entryFromEvent(event, previous, { account, at }) {
  const info = event?.rate_limit_info;
  if (!plain(info) || typeof account !== "string") return null;
  const fresh = Object.fromEntries(WINDOWS.map((name) => [name, eventWindow(info, name)]));
  const other = eventOther(info);
  if (WINDOWS.every((name) => fresh[name] === null) && other === null) return null;
  const known = previous?.account === account ? previous : null;
  const windows = Object.fromEntries(
    WINDOWS.map((name) => [name, fresh[name] ?? known?.[name] ?? emptyWindow()])
  );
  const merged = assemble({
    account,
    source: "event",
    asOf: at,
    subscription: known?.subscription ?? null,
    windows,
    others: mergeOthers(known?.others ?? [], other),
  });
  return { ...merged, status: worstStatus([merged.status, statusOf(info.status)]) };
}

const expired = (window, now) => window.resetsAt !== null && window.resetsAt <= now;

export function pruneEntry(entry, now) {
  if (entry === null || entry === undefined) return null;
  const windows = Object.fromEntries(
    WINDOWS.map((name) => [name, expired(entry[name], now) ? emptyWindow() : entry[name]])
  );
  const others = (entry.others ?? []).filter((row) => !expired(row, now));
  if (WINDOWS.every((name) => windows[name].pct === null) && others.length === 0) return null;
  const unchanged =
    WINDOWS.every((name) => windows[name] === entry[name]) &&
    others.length === (entry.others ?? []).length;
  if (unchanged) return entry;
  return assemble({
    account: entry.account,
    source: entry.source,
    asOf: entry.asOf,
    subscription: entry.subscription,
    windows,
    others,
  });
}

function validEntry(entry) {
  return (
    plain(entry) &&
    typeof entry.account === "string" &&
    validateEvent({ ev: "limits", ...entry }) === null
  );
}

function load(file) {
  let stored;
  try {
    stored = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return { account: null, entries: {} };
  }
  if (!plain(stored) || stored.v !== FILE_VERSION || !plain(stored.entries))
    return { account: null, entries: {} };
  const entries = Object.fromEntries(
    Object.entries(stored.entries).filter(
      ([id, entry]) => validEntry(entry) && entry.account === id
    )
  );
  return { account: typeof stored.account === "string" ? stored.account : null, entries };
}

function oldest(entries) {
  return Object.entries(entries).reduce((found, [id, entry]) => {
    if (found === null || entry.asOf < entries[found].asOf) return id;
    return found;
  }, null);
}

export function createLimits({ file, now = Date.now, onChange = noop }) {
  const store = load(file);
  const entries = store.entries;
  let account = store.account;

  const persist = () => writeJsonAtomic(file, { v: FILE_VERSION, account, entries });

  const read = (id) => {
    if (id === null || !Object.hasOwn(entries, id)) return null;
    return pruneEntry(entries[id], now());
  };

  function keep(entry) {
    entries[entry.account] = entry;
    while (Object.keys(entries).length > MAX_ACCOUNTS) delete entries[oldest(entries)];
    persist();
    if (entry.account === account) onChange(entry);
    return entry;
  }

  return {
    current: () => read(account),
    account: () => account,
    entry: read,
    setAccount(id) {
      if (id === account) return false;
      account = id;
      persist();
      return true;
    },
    applyUsage(entry, id) {
      if (entry !== null) return keep(entry);
      if (!Object.hasOwn(entries, id)) return null;
      delete entries[id];
      persist();
      return null;
    },
    apply(event) {
      if (account === null) return null;
      const next = entryFromEvent(event, read(account), { account, at: now() });
      if (next === null) return null;
      return keep(next);
    },
  };
}
