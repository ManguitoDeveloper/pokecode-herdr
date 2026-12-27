import {
  draftsOf,
  endingOf,
  flagged,
  free,
  holds,
  newLine,
  queues,
  reasonOf,
  resting,
  rests,
  retries,
  without,
} from "../utils/queue-rules.js";

export const QUEUE_CAP = 20;
export const CONFIRM_MS = 300;
export const RETRY_MS = 5000;
export const SHORT_TURN_MS = 3000;
export const PAUSED = Object.freeze({
  stopped: "The turn was stopped, so the waiting messages are paused",
  asked: "A question came up, so the waiting messages are paused",
  fresh: "This looks like a new chat, so the waiting messages are paused",
});
const OLDER_NOT_SENT = "This looks like a new chat, so the older waiting messages were not sent";
export const QUEUE_FULL = `${QUEUE_CAP} messages are already waiting, so this one stays in the box`;

const BUSY_STATES = new Set(["working", "blocked"]);
const UNREAD = Object.freeze({ quiet: true, stopped: false, fresh: false });

/** @param {{ facts: (address: string) => any, screen?: (address: string) => Promise<{ quiet: boolean, stopped: boolean, fresh?: boolean } | null>, release: (address: string, entry: any, still: () => boolean) => Promise<any>, sleep: (ms: number) => Promise<any>, now?: () => number, returned?: (address: string, entries: any[], reason: string, session: string | null, message: string | null) => void, changed?: (address: string) => void }} options */
export function createTypedQueue({
  facts,
  release,
  sleep,
  screen = async () => UNREAD,
  now = () => Date.now(),
  returned = () => {},
  changed = () => {},
}) {
  const lines = new Map();
  const closing = new Map();
  let counter = 0;

  function forget(address, line) {
    if (lines.get(address) !== line || line.entries.length > 0) return;
    if (!line.turning) lines.delete(address);
  }

  function handBack(address, line, entries, reason, message = null) {
    returned(address, entries, reason, line.session, message);
  }

  function pause(address, line, why, message = PAUSED[why]) {
    if (line.paused === message) return;
    Object.assign(line, { paused: message, why, acked: 0 });
    changed(address);
  }

  function empty(address, reason) {
    const line = lines.get(address);
    if (line === undefined) return;
    lines.delete(address);
    line.ended = reason;
    if (line.sending !== null) closing.set(line, address);
    if (line.sending === null && line.entries.length > 0)
      handBack(address, line, line.entries, reason);
    changed(address);
  }

  function look(address, line) {
    const seen = facts(address);
    const ending = endingOf(line, seen);
    if (ending !== null) {
      empty(address, ending);
      return null;
    }
    line.session ??= seen.session;
    return seen;
  }

  function note(address, line, seen) {
    if (!resting(seen)) {
      line.stirred += 1;
      line.quietSince = null;
    }
    if (BUSY_STATES.has(seen.status)) line.turning = false;
    if (seen.status === "blocked" && line.entries.length > 0) pause(address, line, "asked");
  }

  function finish(address, line, entry, failure) {
    closing.delete(line);
    const sent = failure === null || flagged(failure);
    const back = sent ? without(line.entries, entry) : line.entries;
    if (back.length > 0) handBack(address, line, back, line.ended);
  }

  function failed(address, line, entry, error) {
    if (flagged(error)) {
      line.entries = without(line.entries, entry);
      Object.assign(line, { paused: error.message, why: "unconfirmed", acked: 0 });
      handBack(address, line, [], reasonOf(error), error.message);
      look(address, line);
      return;
    }
    if (look(address, line) === null) return;
    if (retries(line, error)) {
      line.retryAt = now() + RETRY_MS;
      return;
    }
    const why = holds(line, error) ? "draft" : "other";
    Object.assign(line, { paused: error.message, why, acked: 0 });
    if (holds(line, error)) {
      handBack(address, line, [], "paused", error.message);
      return;
    }
    line.entries = without(line.entries, entry);
    handBack(address, line, [entry], "refused", error.message);
  }

  async function dispatch(address, line) {
    const [entry] = line.entries;
    line.sending = entry.id;
    changed(address);
    const still = () => lines.get(address) === line && endingOf(line, facts(address)) === null;
    let failure = null;
    try {
      await release(address, entry, still);
    } catch (error) {
      failure = error;
    }
    if (lines.get(address) === line && failure !== null) failed(address, line, entry, failure);
    line.sending = null;
    if (lines.get(address) !== line) finish(address, line, entry, failure);
    if (lines.get(address) === line && failure === null) {
      line.entries = without(line.entries, entry);
      Object.assign(line, { turning: true, quietSince: null, acked: 0, why: null });
    }
    forget(address, line);
    changed(address);
  }

  async function shownOn(address, line) {
    line.checking = true;
    const shown = await screen(address).catch(() => null);
    line.checking = false;
    return lines.get(address) === line ? shown : null;
  }

  async function settleTurn(address, line) {
    const shown = await shownOn(address, line);
    if (shown?.quiet !== true) {
      line.quietSince = null;
      return;
    }
    line.quietSince ??= now();
    if (now() - line.quietSince >= SHORT_TURN_MS) line.turning = false;
  }

  async function confirmed(address, line) {
    const stirred = line.stirred;
    line.checking = true;
    await sleep(CONFIRM_MS);
    line.checking = false;
    if (lines.get(address) !== line || line.stirred !== stirred) return false;
    const second = look(address, line);
    return second !== null && rests(line, second);
  }

  function dropOlder(address, line) {
    const older = line.entries.filter((entry) => entry.id < line.acked);
    if (older.length === 0) return;
    line.entries = line.entries.filter((entry) => entry.id >= line.acked);
    handBack(address, line, older, "fresh", OLDER_NOT_SENT);
    changed(address);
  }

  async function sendConfirmed(address, line) {
    if (!(await confirmed(address, line))) return;
    const shown = await shownOn(address, line);
    const current = shown === null ? null : look(address, line);
    if (current === null || !rests(line, current) || line.entries.length === 0) return;
    if (shown.stopped && !line.acked) return pause(address, line, "stopped");
    const cleared = shown.fresh || line.why === "fresh";
    if (cleared && !line.acked) return pause(address, line, "fresh");
    if (cleared) dropOlder(address, line);
    if (line.entries.length === 0) return forget(address, line);
    await dispatch(address, line);
  }

  async function observe(address) {
    const line = lines.get(address);
    if (line === undefined) return;
    const seen = look(address, line);
    if (seen === null) return;
    note(address, line, seen);
    forget(address, line);
    if (!free(line) || !rests(line, seen)) return;
    if (line.turning) return settleTurn(address, line);
    if (now() < line.retryAt) return;
    return sendConfirmed(address, line);
  }

  async function sendNow(address) {
    const line = lines.get(address);
    if (line === undefined || line.checking || line.sending !== null) return false;
    const cleared = line.why === "fresh" || (await shownOn(address, line))?.fresh === true;
    const seen = lines.get(address) === line ? look(address, line) : null;
    if (seen === null || !rests(line, seen) || line.entries.length === 0) return false;
    Object.assign(line, { paused: null, turning: false, retryAt: 0 });
    await dispatch(address, line);
    const stays = cleared && lines.get(address) === line && line.entries.length > 0;
    if (stays && line.paused === null) pause(address, line, "fresh");
    return true;
  }

  function lineFor(address, seen) {
    const line = lines.get(address);
    if (line !== undefined && endingOf(line, seen) === null) return line;
    if (line !== undefined) empty(address, endingOf(line, seen));
    const fresh = newLine(seen);
    lines.set(address, fresh);
    return fresh;
  }

  return {
    observe,
    sendNow,
    empty,
    resume(address) {
      const line = lines.get(address);
      if (line === undefined) return;
      Object.assign(line, { paused: null, turning: true, quietSince: null, retryAt: 0 });
      changed(address);
    },
    add(address, { text = "", images = [], files = [], context = undefined }) {
      const seen = facts(address);
      if (seen?.live !== true || !queues(seen.harness)) return { ok: false, reason: null };
      const line = lineFor(address, seen);
      if (line.entries.length >= QUEUE_CAP) return { ok: false, reason: QUEUE_FULL };
      if (line.paused !== null) line.acked = counter + 1;
      Object.assign(line, { paused: null, retryAt: 0 });
      counter += 1;
      const entry = { id: counter, text, images, files, context, at: now() };
      line.entries = [...line.entries, entry];
      changed(address);
      return { ok: true, entry };
    },
    remove(address, id) {
      const line = lines.get(address);
      if (line === undefined || line.sending === id) return false;
      const rest = line.entries.filter((entry) => entry.id !== id);
      if (rest.length === line.entries.length) return false;
      line.entries = rest;
      forget(address, line);
      changed(address);
      return true;
    },
    list(address) {
      const line = lines.get(address);
      if (line === undefined) return [];
      return line.entries.map((entry) => ({ ...entry, sending: entry.id === line.sending }));
    },
    notice: (address) => lines.get(address)?.paused ?? null,
    why: (address) => lines.get(address)?.why ?? null,
    addresses: () => [...lines.keys()],
    drafts: () => draftsOf(lines, closing),
  };
}
