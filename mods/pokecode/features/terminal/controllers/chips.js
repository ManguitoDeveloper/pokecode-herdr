import { attempt, createGitStat, guardedGit } from "../../../shared/lib/git/stat.js";

export const CHIPS_TTL_MS = 5000;
const CHIPS_IDLE_TTL_MS = 30_000;
const RUNTIME_TTL_MS = 600_000;

const VERSION = /^v?\d+(\.\d+)*/;
const RUNTIME_SCRIPT = "test -f package.json && node --version";
const NO_CHANGES = { files: 0, added: 0, removed: 0 };

export function parseRuntime(stdout) {
  const text = String(stdout ?? "").trim();
  if (!VERSION.test(text)) return null;
  return text.startsWith("v") ? text : `v${text}`;
}

export function parseBranch(stdout) {
  const name = String(stdout ?? "").trim();
  if (name === "") return null;
  return name;
}

export function sameChips(a, b) {
  if (a === null || b === null) return a === b;
  return (
    a.runtime === b.runtime &&
    a.branch === b.branch &&
    a.files === b.files &&
    a.added === b.added &&
    a.removed === b.removed
  );
}

async function readBranch(exec, where) {
  const named = await attempt(() =>
    exec("git", guardedGit("symbolic-ref", "-q", "--short", "HEAD"), where)
  );
  if (named.code === 0) return parseBranch(named.stdout);
  const detached = await attempt(() =>
    exec("git", guardedGit("rev-parse", "--short", "HEAD"), where)
  );
  if (detached.code === 0) return parseBranch(detached.stdout);
  return null;
}

function createRuntimes(exec, now) {
  const known = new Map();
  return async (where) => {
    const last = known.get(where.cwd);
    if (last !== undefined && now() - last.at < RUNTIME_TTL_MS) return last.value;
    const read = await attempt(() => exec("/bin/sh", ["-c", RUNTIME_SCRIPT], where));
    const value = read.code === 0 ? parseRuntime(read.stdout) : null;
    known.set(where.cwd, { at: now(), value });
    return value;
  };
}

export function createTermChips({
  exec,
  now = Date.now,
  stat = createGitStat({ exec, now }),
  ttl = CHIPS_TTL_MS,
  timeout = 5000,
}) {
  const state = { cwd: null, at: -Infinity, chips: null, pending: null };
  const runtimeOf = createRuntimes(exec, now);
  const ageFor = (busy) => (busy ? ttl : CHIPS_IDLE_TTL_MS);

  const due = (cwd, busy = true) => cwd !== state.cwd || now() - state.at >= ageFor(busy);

  async function read(cwd, maxAge) {
    const where = { cwd, timeout };
    const [branch, diff, runtime] = await Promise.all([
      readBranch(exec, where),
      stat.stat(cwd, { maxAge }),
      runtimeOf(where),
    ]);
    const counts = branch !== null && diff.stat !== null ? diff.stat : NO_CHANGES;
    return { at: diff.at, chips: { runtime, branch, ...counts } };
  }

  async function load(cwd, maxAge) {
    const { at, chips } = await read(cwd, maxAge);
    if (state.pending?.cwd !== cwd) return false;
    const changed = state.cwd !== cwd || !sameChips(chips, state.chips);
    Object.assign(state, { cwd, at: Math.min(at, now()), chips });
    return changed;
  }

  return {
    due,
    current: (cwd) => (cwd === state.cwd ? state.chips : null),
    refresh(cwd, force = false, busy = true) {
      if (!cwd) {
        const changed = state.chips !== null;
        Object.assign(state, { cwd: null, at: -Infinity, chips: null, pending: null });
        return Promise.resolve(changed);
      }
      if (state.pending?.cwd === cwd) return state.pending.promise;
      if (!force && !due(cwd, busy)) return Promise.resolve(false);
      const pending = { cwd, promise: null };
      pending.promise = load(cwd, force ? 0 : ageFor(busy)).finally(() => {
        if (state.pending === pending) state.pending = null;
      });
      state.pending = pending;
      return pending.promise;
    },
  };
}
