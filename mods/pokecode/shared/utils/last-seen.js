export const STALE_AFTER_MS = 4000;
export const USAGE_STALE_MS = 600000;

const finite = (value) => typeof value === "number" && Number.isFinite(value);
const pad = (value) => String(value).padStart(2, "0");

export function clockOf(at) {
  const date = new Date(at);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function lastSeenText(at) {
  return `last seen ${clockOf(at)}`;
}

export function staleSince({ live, since, now, after = 0 }) {
  if (live || !finite(since) || since <= 0) return null;
  if (now - Math.max(since, after) < STALE_AFTER_MS) return null;
  return since;
}

export function linkLive(lostAt, now) {
  return staleSince({ live: lostAt === null, since: lostAt, now }) === null;
}

export function limitsSeenAt({ asOf, live, now }) {
  if (!finite(asOf) || asOf <= 0) return null;
  if (!live || now - asOf > USAGE_STALE_MS) return asOf;
  return null;
}
