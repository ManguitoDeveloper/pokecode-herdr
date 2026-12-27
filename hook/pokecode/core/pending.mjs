import { join } from "node:path";
import { PENDING } from "./config.mjs";
import { files, readJson, remove, writeJson } from "./files.mjs";
import { safe, sessionLock } from "./ids.mjs";
import { take, withLock } from "./lock.mjs";
import { spoken } from "./text.mjs";

const PENDING_CLAIM_WINDOW_MS = 30 * 1000;

const queuedFor = (session, type) => {
  const prefix = `${safe(session)}__`;
  const oldest = Date.now() - PENDING_CLAIM_WINDOW_MS;
  return files(PENDING)
    .filter((name) => name.startsWith(prefix) && name.endsWith(".json"))
    .map((name) => ({ path: join(PENDING, name), pending: readJson(join(PENDING, name)) }))
    .filter(({ pending }) => pending?.type === type && pending.at >= oldest);
};

export const claimDescription = (session, type) =>
  withLock(sessionLock(PENDING, session), () => {
    const queued = queuedFor(session, type);
    if (queued.length === 0) return "";
    const [first] = queued;
    const certain = queued.every(
      ({ pending }) => !pending.shared && pending.description === first.pending.description
    );
    if (!certain) {
      for (const { path, pending } of queued) writeJson(path, { ...pending, shared: true });
      return "";
    }
    if (queued.length === 1 && !take(first.path)) return "";
    return spoken(first.pending.description);
  });

export const queuePending = (event, type, at) =>
  writeJson(join(PENDING, `${safe(event.sessionId)}__${at}__${safe(event.callId)}.json`), {
    type,
    description: spoken(event.input.description),
    at,
    harness: event.harness,
  });

export const dropPending = (session, callId) =>
  withLock(sessionLock(PENDING, session), () => {
    for (const name of files(PENDING)) {
      if (name.startsWith(`${safe(session)}__`) && name.endsWith(`__${safe(callId)}.json`))
        remove(join(PENDING, name));
    }
  });
