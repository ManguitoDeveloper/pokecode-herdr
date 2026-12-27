const READ_ONLY = [
  "--no-optional-locks",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "diff.autoRefreshIndex=false",
];
const NOT_A_REPOSITORY = /not a git repository/i;
const QUIET_BRANCHES = new Set(["main", "master"]);
const REF_PATH = /\/(HEAD|packed-refs)$|\/refs\//;
const WATCH_LIMIT = 16;
const PARTS = [
  ["files", /(\d+) files? changed/],
  ["added", /(\d+) insertions?\(\+\)/],
  ["removed", /(\d+) deletions?\(-\)/],
];

export const gitArgs = (...args) => [...READ_ONLY, ...args];

export const repoKey = (on, common) => JSON.stringify([on ?? null, common]);

const lastLine = (text) => text.replace(/\n$/, "");

const baseName = (path) => path.replace(/\/+$/, "").split("/").pop();

export function repoName(common) {
  if (common.endsWith("/.git")) return baseName(common.slice(0, -5));
  return baseName(common).replace(/\.git$/, "");
}

function placeOf(folder) {
  if (typeof folder === "string") return { cwd: folder, on: null };
  return { cwd: folder.cwd, on: folder.on ?? null };
}

async function allDone(runs) {
  const done = await Promise.allSettled(runs);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

function parseCounts(result) {
  if (result.code !== 0) return { ahead: 0, behind: 0, upstream: false };
  const [ahead, behind] = result.stdout.trim().split(/\s+/).map(Number);
  return { ahead, behind, upstream: true };
}

export async function readGit(exec, folder) {
  const where = placeOf(folder);
  const ask = (...args) => exec("git", gitArgs(...args), where);
  const [top, gitDir, common] = await allDone([
    ask("rev-parse", "--path-format=absolute", "--show-toplevel"),
    ask("rev-parse", "--path-format=absolute", "--git-dir"),
    ask("rev-parse", "--path-format=absolute", "--git-common-dir"),
  ]);
  if ([gitDir, common].some((r) => r.code !== 0 && NOT_A_REPOSITORY.test(r.stderr))) return null;
  if (gitDir.code !== 0 || common.code !== 0)
    throw new Error(gitDir.stderr || common.stderr || "git could not answer");
  const [head, counts] = await allDone([
    ask("symbolic-ref", "-q", "HEAD"),
    ask("rev-list", "--left-right", "--count", "HEAD...@{upstream}"),
  ]);
  if (head.code > 1) throw new Error(head.stderr || "git could not answer");
  const commonDir = lastLine(common.stdout);
  const detached = head.code !== 0;
  return {
    name: repoName(commonDir),
    branch: detached ? null : head.stdout.trim().replace(/^refs\/heads\//, ""),
    detached,
    ...parseCounts(counts),
    repo: repoKey(where.on, commonDir),
    common: commonDir,
    top: top.code === 0 ? lastLine(top.stdout) : null,
    linked: lastLine(gitDir.stdout) !== commonDir,
    on: where.on,
  };
}

export function gitTail(info, name, { tree = false } = {}) {
  if (!info) return { where: "", ahead: 0, behind: 0, text: "" };
  const same = (text) => text.toLowerCase() === name.toLowerCase();
  const raw = info.detached ? "detached" : info.branch;
  const branch = same(raw) || QUIET_BRANCHES.has(raw) ? "" : raw;
  const repo = tree || same(info.name) ? "" : info.name;
  const where = [repo, branch].filter(Boolean).join(" · ");
  const counts = [];
  if (info.ahead > 0) counts.push(`↑${info.ahead}`);
  if (info.behind > 0) counts.push(`↓${info.behind}`);
  const text = [where, ...counts].filter(Boolean).join(" ");
  return { where, ahead: info.ahead, behind: info.behind, text };
}

export function refsChanged(paths) {
  return paths.some((path) => REF_PATH.test(path));
}

export function createRepoWatch({ watchFolder, onChange, limit = WATCH_LIMIT }) {
  const watching = new Map();

  async function follow(repo, first) {
    let current = first;
    try {
      for (;;) {
        const paths = await current;
        if (watching.get(repo) !== current) return;
        current = watchFolder(repo);
        watching.set(repo, current);
        if (refsChanged(paths)) onChange(repo, paths);
      }
    } catch {
      if (watching.get(repo) === current) watching.delete(repo);
    }
  }

  function start(repo) {
    let first;
    try {
      first = watchFolder(repo);
    } catch {
      return;
    }
    watching.set(repo, first);
    follow(repo, first);
  }

  return {
    sync(repos) {
      const wanted = new Set(repos);
      for (const [repo, pending] of watching) {
        if (wanted.has(repo)) continue;
        watching.delete(repo);
        pending.cancel();
      }
      for (const repo of wanted) {
        if (watching.has(repo) || watching.size >= limit) continue;
        start(repo);
      }
    },
    watched: () => [...watching.keys()],
    unwatched: (repos) => [...new Set(repos)].filter((repo) => !watching.has(repo)),
    close() {
      for (const pending of watching.values()) pending.cancel();
      watching.clear();
    },
  };
}

export function parseShortstat(text) {
  const out = { files: 0, added: 0, removed: 0 };
  const source = String(text ?? "");
  for (const [key, pattern] of PARTS) {
    const match = pattern.exec(source);
    if (match) out[key] = Number(match[1]);
  }
  return out;
}
