const MINUTE_MS = 60_000;
const STAT_TIMEOUT_MS = 3_000;

export const IDLE_LIMIT_MS = { transcript: 20 * MINUTE_MS, hook: 30 * MINUTE_MS };
export const REPLACED_IDLE_MS = 5 * MINUTE_MS;

export function signalOf(entry) {
  return entry.touched > 0 ? "transcript" : "hook";
}

export function lastActive(entry) {
  return Math.max(entry.started ?? 0, entry.beat ?? 0, entry.said ?? 0, entry.touched ?? 0);
}

export function expired(now, entry) {
  return now - lastActive(entry) > IDLE_LIMIT_MS[signalOf(entry)];
}

export function replaced(now, entry, entries) {
  if (entry.status !== "working") return false;
  const active = lastActive(entry);
  if (now - active <= REPLACED_IDLE_MS) return false;
  return entries.some(
    (other) =>
      other !== entry &&
      other.session === entry.session &&
      other.type === entry.type &&
      (other.started ?? 0) > active
  );
}

export function needsStat(now, entry, entries = []) {
  if (entry.status !== "working" || typeof entry.transcript !== "string") return false;
  const quiet = { ...entry, touched: null };
  return now - lastActive(quiet) > IDLE_LIMIT_MS.transcript || replaced(now, quiet, entries);
}

export function statBatch(paths) {
  const valid = [...new Set(paths)].filter(
    (path) => typeof path === "string" && path.startsWith("/") && !path.includes("\n")
  );
  if (valid.length === 0) return null;
  return { args: ["-f", "%m %N", "--", ...valid], timeout: STAT_TIMEOUT_MS };
}

export function parseMtimes(result) {
  const times = new Map();
  for (const line of String(result?.stdout ?? "").split("\n")) {
    const match = /^(\d+) (\/.+)$/.exec(line);
    if (match) times.set(match[2], Number(match[1]) * 1000);
  }
  return times;
}
