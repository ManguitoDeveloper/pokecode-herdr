import { isPlace } from "./held-input.mjs";

const SHOWN_MAX = 64;

const shownOf = (terminals) => new Set((terminals ?? []).slice(0, SHOWN_MAX).filter(isPlace));

function lostSince(before, front, now) {
  if (front) return null;
  if (before?.front) return now;
  return before?.lostAt ?? null;
}

export function createWindows({ graceMs, quietMs }) {
  const windows = new Map();

  const heardAt = ([conn, state]) => Math.max(state.declaredAt, conn.heard ?? 0);

  const hereUntil = (entry) => {
    const [, { front, lostAt }] = entry;
    const silentAt = heardAt(entry) + quietMs;
    if (front) return silentAt;
    return lostAt === null ? 0 : Math.min(lostAt + graceMs, silentAt);
  };

  return {
    declare(conn, { open, front, terminals }) {
      const before = windows.get(conn);
      const lostAt = lostSince(before, front, Date.now());
      const declaredAt = Date.now();
      windows.set(conn, { open, front, lostAt, declaredAt, shown: shownOf(terminals) });
      return before === undefined;
    },
    drop: (conn) => windows.delete(conn),
    has: (conn) => windows.has(conn),
    each(visit) {
      for (const conn of windows.keys()) visit(conn);
    },
    shows: ({ session, pane, tab }) =>
      [...windows.values()].some(({ shown }) =>
        [session, pane, tab].some((place) => shown.has(place))
      ),
    look() {
      const now = Date.now();
      const open = [...windows].filter((entry) => entry[1].open && heardAt(entry) + quietMs > now);
      if (open.length === 0) return { why: "closed" };
      const left = Math.max(...open.map(hereUntil)) - now;
      return left > 0 ? { why: null, ms: left } : { why: "away" };
    },
  };
}
