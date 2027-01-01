import { folderPath, isSessionId } from "../utils/record.js";

/** @type {{ session: string | null, cwd: string | null, resting: boolean, worked: boolean, at: number | null, last: number | null, harness: string | null, past: boolean, idle: boolean, unsent: boolean, unknown: boolean }} */
export const UNASKED = Object.freeze({
  session: null,
  cwd: null,
  resting: false,
  worked: false,
  at: null,
  last: null,
  harness: null,
  past: false,
  idle: false,
  unsent: false,
  unknown: false,
});

const timeOf = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** @param {{ session?: unknown, cwd?: unknown, resting?: unknown, worked?: unknown, at?: unknown, harness?: unknown, past?: unknown, idle?: unknown, unsent?: unknown, unknown?: unknown }} chat */
const askedFrom = ({
  session,
  cwd,
  resting,
  worked,
  at,
  harness,
  past,
  idle,
  unsent,
  unknown,
}) => ({
  session: typeof session === "string" && isSessionId(session) ? session : null,
  cwd: folderPath(cwd),
  resting: resting === true,
  worked: worked === true,
  at: timeOf(at),
  last: timeOf(at),
  harness: typeof harness === "string" ? harness : null,
  past: past === true,
  idle: idle === true,
  unsent: unsent === true,
  unknown: unknown === true,
});

export const sameAsked = (left, right) =>
  Object.keys(UNASKED).every((key) => left[key] === right[key]);

export function createAsked() {
  const turnEnds = new Map();
  return function asked(chat) {
    const next = askedFrom(chat);
    if (next.idle) return turnEnds.get(next.session) === next.at ? next : { ...next, at: null };
    if (next.resting) turnEnds.set(next.session, next.at);
    return next;
  };
}
