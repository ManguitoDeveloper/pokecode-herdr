import { lastSeenText, limitsSeenAt } from "../../shared/utils/last-seen.js";
import { finite, formatTokens } from "../../shared/utils/format.js";
import { tierName } from "../../shared/theme/tokens.js";

const WINDOWS = Object.freeze([
  { key: "five_hour", label: "5 h" },
  { key: "seven_day", label: "7 d" },
]);
export const NO_PCT = "--";
export const UNTITLED_CHAT = "Untitled chat";
export const EMPTY_TOKENS = Object.freeze({
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  total: 0,
});

const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK_DAYS = 7;
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const SOURCE_TEXT = Object.freeze({
  usage: "from /usage",
  event: "from the last turn",
  screen: "from the terminal",
});
const STATUS_RANK = Object.freeze({ allowed: 0, allowed_warning: 1, rejected: 2 });
const ACCOUNT_TAG_LENGTH = 4;
const SCREEN_ACCOUNT = "screen";
const QUOTA_STALE_MS = 45 * MINUTE;
const SCREEN_WINDOWS = new Map([
  ["session", "five_hour"],
  ["weekly", "seven_day"],
]);
const RESET_TEXT = /^(?:([A-Za-z]{3}) (\d{1,2}) at )?(\d{1,2})(?::(\d{2}))?\s*([ap])m\b/i;

const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const pad = (value) => String(value).padStart(2, "0");
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export function tierOf(pct) {
  if (!finite(pct)) return null;
  return tierName(pct);
}

export function formatPct(pct) {
  if (!finite(pct)) return "";
  return `${clamp(Math.round(pct), 0, 100)}%`;
}

function clockText(date) {
  const hours = date.getHours() % 12 || 12;
  const suffix = date.getHours() < 12 ? "AM" : "PM";
  return `${hours}:${pad(date.getMinutes())} ${suffix}`;
}

function calendarDays(from, to) {
  const start = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const end = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((end - start) / DAY);
}

export function formatReset(resetsAt, now) {
  if (!finite(resetsAt) || resetsAt <= 0) return "";
  const current = new Date(now);
  if (resetsAt <= current.getTime()) return "reset passed";
  const at = new Date(resetsAt);
  const clock = clockText(at);
  const ahead = calendarDays(current, at);
  if (ahead === 0) return `resets ${clock}`;
  if (ahead < WEEK_DAYS) return `resets ${DAY_NAMES[at.getDay()]} ${clock}`;
  return `resets ${MONTH_NAMES[at.getMonth()]} ${at.getDate()} ${clock}`;
}

export function staleness(at, now) {
  if (!finite(at) || at <= 0) return "";
  const age = Math.max(0, new Date(now).getTime() - at);
  if (age < MINUTE) return "as of just now";
  if (age < HOUR) return `as of ${Math.floor(age / MINUTE)} min ago`;
  if (age < DAY) return `as of ${Math.floor(age / HOUR)} h ago`;
  return `as of ${Math.floor(age / DAY)} d ago`;
}

export function dayKey(now) {
  const date = new Date(now);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function shiftDay(key, delta) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + delta)).toISOString().slice(0, 10);
}

function weekdayOf(key) {
  const [year, month, day] = key.split("-").map(Number);
  return DAY_NAMES[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
}

export function dayBars(days, count = 14, today = null) {
  const list = Array.isArray(days) ? days : [];
  const last =
    today ?? list.reduce((latest, entry) => (entry.day > latest ? entry.day : latest), "");
  if (last === "") return [];
  const totals = new Map(list.map((entry) => [entry.day, entry.tokens?.total ?? 0]));
  const keys = Array.from({ length: count }, (_, index) => shiftDay(last, index - count + 1));
  const peak = Math.max(0, ...keys.map((key) => totals.get(key) ?? 0));
  return keys.map((key) => {
    const total = totals.get(key) ?? 0;
    return {
      day: key,
      label: String(Number(key.slice(8))),
      weekday: weekdayOf(key),
      total,
      text: formatTokens(total),
      ratio: peak > 0 ? total / peak : 0,
      today: key === today,
    };
  });
}

export function todayTokens(days, key) {
  const found = (Array.isArray(days) ? days : []).find((entry) => entry.day === key);
  return { ...EMPTY_TOKENS, ...found?.tokens };
}

export function chatRows(chats, chatIds, summaries = new Map()) {
  const rows = [...new Set(chatIds ?? [])].map((chat) => {
    const summary = summaries.get(chat);
    const tokens = { ...EMPTY_TOKENS, ...(chats?.[chat] ?? summary?.tokens) };
    return {
      chat,
      title: summary?.title || UNTITLED_CHAT,
      total: tokens.total,
      text: formatTokens(tokens.total),
      cacheRead: tokens.cacheRead,
      cacheText: formatTokens(tokens.cacheRead),
    };
  });
  return rows.sort((a, b) => b.total - a.total);
}

export function accountTag(account) {
  if (typeof account !== "string" || account === "" || account === SCREEN_ACCOUNT) return "";
  return `#${account.slice(0, ACCOUNT_TAG_LENGTH).toUpperCase()}`;
}

export function shownLimits(limits) {
  if (!plain(limits) || typeof limits.account !== "string" || limits.account === "") return null;
  return limits;
}

function asOfOf(limits) {
  return limits?.asOf ?? limits?.at ?? null;
}

export function resetOfScreen(text, now) {
  const found = RESET_TEXT.exec(String(text ?? "").trim());
  if (found === null) return null;
  const [, monthName, day, hourText, minuteText, meridiem] = found;
  const hour = Number(hourText);
  const minute = Number(minuteText ?? 0);
  const month =
    monthName === undefined
      ? -1
      : MONTH_NAMES.findIndex((name) => name.toLowerCase() === monthName.toLowerCase());
  if (hour < 1 || hour > 12 || minute > 59 || (monthName !== undefined && month === -1))
    return null;
  const clock = (hour % 12) + (meridiem.toLowerCase() === "p" ? 12 : 0);
  const current = new Date(now);
  if (monthName === undefined) {
    const next = new Date(
      current.getFullYear(),
      current.getMonth(),
      current.getDate(),
      clock,
      minute
    );
    if (next.getTime() <= now) next.setDate(next.getDate() + 1);
    return next.getTime();
  }
  const dated = new Date(current.getFullYear(), month, Number(day), clock, minute);
  if (dated.getTime() <= now) dated.setFullYear(dated.getFullYear() + 1);
  return dated.getTime();
}

const emptyWindow = () => ({ pct: null, resetsAt: null, status: null });

export function limitsWithScreen(engine, screen, account = null) {
  const key = SCREEN_WINDOWS.get(screen?.window);
  if (key === undefined) return engine;
  const base = shownLimits(engine);
  if (base !== null && (asOfOf(base) ?? 0) >= screen.at) return engine;
  const window = {
    pct: screen.pct,
    resetsAt: resetOfScreen(screen.resetsText, screen.at),
    status: screen.pct >= 100 ? "rejected" : "allowed",
  };
  const known = base ?? {
    account: account ?? SCREEN_ACCOUNT,
    subscription: null,
    status: "allowed",
    five_hour: emptyWindow(),
    seven_day: emptyWindow(),
    others: [],
  };
  return { ...known, source: "screen", asOf: screen.at, at: screen.at, [key]: window };
}

export function limitsLastSeen(limits, now, live = true) {
  const shown = shownLimits(limits);
  if (shown === null) return null;
  return limitsSeenAt({ asOf: asOfOf(shown), live, now });
}

export function accountLine(limits, now, live = true) {
  const shown = shownLimits(limits);
  if (shown === null) return "";
  const seenAt = limitsLastSeen(shown, now, live);
  const age = seenAt === null ? staleness(asOfOf(shown), now) : lastSeenText(seenAt);
  const parts = [accountTag(shown.account), shown.subscription, age];
  return parts.filter((part) => typeof part === "string" && part !== "").join(" · ");
}

export function sourceLine(limits) {
  const text = SOURCE_TEXT[limits?.source];
  if (text === undefined) return "";
  return `Limits ${text}`;
}

export function weekTokens(days, resetsAt, now) {
  if (!Array.isArray(days) || days.length === 0) return null;
  const today = dayKey(now);
  const anchored = finite(resetsAt) && resetsAt > now;
  const first = anchored ? dayKey(resetsAt - WEEK_DAYS * DAY) : shiftDay(today, 1 - WEEK_DAYS);
  return days.reduce(
    (sum, entry) =>
      entry.day >= first && entry.day <= today ? sum + (entry.tokens?.total ?? 0) : sum,
    0
  );
}

function rowText(pct, tokens) {
  const percent = formatPct(pct);
  if (percent === "") return NO_PCT;
  if (tokens === null) return percent;
  return `${formatTokens(tokens, " ")} \u00b7 ${percent}`;
}

function rowOf(entry, { key, label }, now, tokens = null) {
  const reset = formatReset(entry?.resetsAt, now);
  const passed = reset === "reset passed";
  const pct = finite(entry?.pct) && !passed ? entry.pct : null;
  return {
    key,
    label,
    pct,
    text: rowText(pct, tokens),
    tokenText: tokens === null ? "" : formatTokens(tokens, " "),
    tier: tierOf(pct),
    ratio: pct === null ? 0 : clamp(pct, 0, 100) / 100,
    status: pct === null ? null : (entry.status ?? null),
    stale: passed,
    reset,
  };
}

export function windowRows(limits, now, days = null) {
  const shown = shownLimits(limits);
  return WINDOWS.map((window) => {
    const entry = shown?.[window.key];
    const tokens = window.key === "seven_day" ? weekTokens(days, entry?.resetsAt, now) : null;
    return rowOf(entry, window, now, tokens);
  });
}

export function otherRows(limits, now) {
  const shown = shownLimits(limits);
  const rows = Array.isArray(shown?.others) ? shown.others : [];
  return rows
    .filter(plain)
    .map((row) => rowOf(row, { key: String(row.key), label: String(row.label ?? row.key) }, now));
}

export function flagged(row) {
  return row.status === "allowed_warning" || row.status === "rejected";
}

function worseThan(row, other) {
  const rank = (candidate) => STATUS_RANK[candidate.status] ?? 0;
  if (rank(row) !== rank(other)) return rank(row) > rank(other);
  return row.pct > other.pct;
}

export function worstOf(entries, rowIn = (entry) => entry) {
  if (entries.length === 0) return null;
  return entries.reduce((worst, entry) => (worseThan(rowIn(entry), rowIn(worst)) ? entry : worst));
}

export function worstWindow(limits, now, days = null) {
  return worstOf(windowRows(limits, now, days).filter((row) => row.pct !== null));
}

export function quotaRows(quota, now) {
  const windows = Array.isArray(quota?.windows) ? quota.windows : [];
  return windows.map((window) => {
    const status = window.pct >= 100 ? "rejected" : "allowed";
    return rowOf({ ...window, status }, window, now);
  });
}

export function quotaSeenAt(quota, now, live = true) {
  const asOf = quota?.asOf;
  if (!finite(asOf) || asOf <= 0) return null;
  if (!live || now - asOf > QUOTA_STALE_MS) return asOf;
  return null;
}

export function quotaWorst(quota, now, live = true) {
  if (quota === null || quota.status === "unavailable") return null;
  if (quotaSeenAt(quota, now, live) !== null) return null;
  return worstOf(quotaRows(quota, now).filter((row) => row.pct !== null));
}
