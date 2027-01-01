const SILENT_AFTER_MS = 60 * 1000;
const FORGOTTEN_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

export function stateOf({ session, past, unsent, record, pick }) {
  if (session === null) return { state: past ? "empty" : "new", topics: [] };
  const own = record?.topics ?? [];
  if (own.some((entry) => entry.by === "write")) return { state: "own", topics: own };
  if (pick !== null) {
    const others = own.filter((entry) => entry.topic !== pick.topic);
    return { state: "picked", topics: [pick, ...others] };
  }
  if (own.length > 0) return { state: "own", topics: own };
  if (record !== null && record.tasks.length > 0) return { state: "tasks", topics: [] };
  return { state: unsent ? "new" : "empty", topics: [] };
}

export function isSilent({ session, record, resting, worked, at, last, now }) {
  if (session === null || !resting || !worked) return false;
  if (last !== null && now - last > FORGOTTEN_AFTER_MS) return false;
  if (record === null) return true;
  if (record.seen === null || at === null) return false;
  return at - record.seen > SILENT_AFTER_MS;
}
