import { gitArgs, repoName } from "../../../shared/lib/git/git.js";

export const PROJECT_TTL_MS = 60_000;
export const PROJECT_CACHE_MAX = 64;
const TIMEOUT_MS = 4000;

const baseName = (path) => path.replace(/\/+$/, "").split("/").pop();

export function projectLabel(cwd, info) {
  if (info?.linked && info.branch) return info.branch;
  if (info) return info.name;
  return baseName(cwd);
}

export async function readProject(exec, cwd) {
  const ask = (...args) => exec("git", gitArgs(...args), { cwd, timeout: TIMEOUT_MS });
  const dirs = await ask("rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir");
  if (dirs.code !== 0) return null;
  const [gitDir, common] = dirs.stdout.split("\n");
  const linked = gitDir !== common;
  if (!linked) return { name: repoName(common), branch: null, linked };
  const head = await ask("symbolic-ref", "-q", "--short", "HEAD");
  return { name: repoName(common), branch: head.code === 0 ? head.stdout.trim() : null, linked };
}

export function createProjects({
  exec,
  now = Date.now,
  ttl = PROJECT_TTL_MS,
  max = PROJECT_CACHE_MAX,
}) {
  const cache = new Map();
  const queue = [];
  const waiting = new Set();
  let running = false;
  let dirty = false;

  function remember(cwd, label) {
    if (cache.get(cwd)?.label !== label) dirty = true;
    cache.set(cwd, { label, at: now() });
  }

  async function resolve(cwd) {
    try {
      remember(cwd, projectLabel(cwd, await readProject(exec, cwd)));
    } catch {
      remember(cwd, cache.get(cwd)?.label ?? baseName(cwd));
    }
  }

  async function drain() {
    if (running) return;
    running = true;
    while (queue.length > 0) {
      const cwd = queue.shift();
      await resolve(cwd);
      waiting.delete(cwd);
    }
    running = false;
  }

  function enqueue(cwd) {
    if (waiting.has(cwd)) return;
    waiting.add(cwd);
    queue.push(cwd);
    drain();
  }

  function trim() {
    for (const cwd of cache.keys()) {
      if (cache.size <= max) return;
      if (!waiting.has(cwd)) cache.delete(cwd);
    }
  }

  return {
    label(cwd) {
      if (typeof cwd !== "string" || cwd === "") return "";
      let entry = cache.get(cwd);
      if (entry === undefined) {
        entry = { label: baseName(cwd), at: -Infinity };
        cache.set(cwd, entry);
        trim();
      }
      if (now() - entry.at >= ttl) enqueue(cwd);
      return entry.label;
    },
    take() {
      const changed = dirty;
      dirty = false;
      return changed;
    },
  };
}
