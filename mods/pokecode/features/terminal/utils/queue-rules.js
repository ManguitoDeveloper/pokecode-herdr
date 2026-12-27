import { capable, harnessOf } from "../../../shared/lib/harness/harness.js";
import {
  BUSY_CODE,
  SOMEONE_TYPING,
  draftKept,
  movedOn,
  notReady,
} from "../controllers/typed-send.js";
import { readerOf } from "./reader/reader.registry.js";

export const queues = (harness) => {
  const known = harnessOf(harness);
  return capable(known, "compose") && !capable(known, "engineChat");
};

const RESTING = new Set(["idle", "done"]);

export const resting = (seen) => RESTING.has(seen.status);

export const rests = (line, seen) => resting(seen) && seen.session === line.session;

export const free = (line) =>
  !line.checking && line.sending === null && line.paused === null && line.entries.length > 0;

export function endingOf(line, seen) {
  if (seen === null || seen === undefined) return "gone";
  if (seen.live !== true || seen.harness !== line.harness) return "program";
  if (line.session !== null && seen.session !== null && seen.session !== line.session)
    return "session";
  return null;
}

export function retries(line, error) {
  if (error.code === BUSY_CODE) return true;
  const { name } = harnessOf(line.harness);
  const { asking, starting, shellMode, dialog } = readerOf(line.harness).copy;
  const menu = `${name} is showing `;
  const known = [SOMEONE_TYPING, movedOn(name), notReady(name)];
  return (
    [...known, asking, starting, shellMode].includes(error.message) ||
    (dialog !== undefined && error.message.startsWith(menu))
  );
}

export const holds = (line, error) => error.message === draftKept(harnessOf(line.harness).name);

export const without = (entries, entry) => entries.filter((other) => other.id !== entry.id);

export const flagged = (error) => error.unsent === true || error.unchecked === true;

export function reasonOf(error) {
  if (error.unsent === true) return "unsent";
  if (error.unchecked === true) return "unchecked";
  return "refused";
}

export function draftOfEntries(entries) {
  if (entries.length === 0) return null;
  return {
    text: entries
      .map((entry) => entry.text)
      .filter(Boolean)
      .join("\n\n"),
    images: entries.flatMap((entry) => entry.images ?? []),
    files: entries.flatMap((entry) => entry.files ?? []),
    at: Math.min(...entries.map((entry) => entry.at)),
  };
}

export function draftsOf(lines, closing) {
  const open = [...lines].map(([address, line]) => [line, address]);
  const found = [...closing, ...open].map(([line, address]) => {
    const waiting = line.entries.filter((entry) => entry.id !== line.sending);
    return { address, session: line.session, draft: draftOfEntries(waiting) };
  });
  return found.filter(({ draft }) => draft !== null);
}

export function newLine({ harness, session }) {
  return {
    harness,
    session,
    entries: [],
    sending: null,
    checking: false,
    paused: null,
    why: null,
    acked: 0,
    turning: false,
    quietSince: null,
    stirred: 0,
    retryAt: 0,
    ended: null,
  };
}
