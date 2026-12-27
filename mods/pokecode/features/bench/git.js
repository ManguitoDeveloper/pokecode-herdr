import { parseLog, parseNameStatus } from "./lanes.js";
import {
  applyNumstat,
  canWrite,
  parseIgnored,
  parseNumstat,
  parseStatusV2,
  parseWorktrees,
  resolveRepoPaths,
} from "./repos.js";

/** @public */
export const LITERAL = "--literal-pathspecs";
/** @public */
export const READ_FLAGS = [
  "--no-optional-locks",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "diff.autoRefreshIndex=false",
];
const DIFF_FLAGS = ["--no-ext-diff", "--no-textconv", "--no-color"];
const TRASH = "/usr/bin/trash";
const COMMIT_TIMEOUT_MS = 600000;
export const READ_ONLY_ERROR = "This repository is read-only.";

const CHUNK = 200;
const LOG_LIMIT = 300;
const LOG_MAX = 1000;
const LOG_FORMAT = "--format=%H%x00%P%x00%D%x00%an%x00%at%x00%s";
const COMMIT_FILES_MAX = 500;
const MAX_MESSAGE = 20000;
const REV = /^[0-9a-f]{4,64}$/i;
const DIFF_ARGS_BY_SIDE = {
  staged: ["diff", "--cached"],
  unstaged: ["diff"],
};

function fail(error) {
  return { ok: false, error };
}

function messageOf(result) {
  const text = (result.stderr || result.stdout || "").trim();
  if (text !== "") return text;
  return `git exited with ${result.code}`;
}

function chunks(list) {
  const out = [];
  for (let index = 0; index < list.length; index += CHUNK)
    out.push(list.slice(index, index + CHUNK));
  return out;
}

/** @public */
export function safeRelativePath(path) {
  if (typeof path !== "string" || path === "" || path.includes("\0")) return false;
  if (path.startsWith("/")) return false;
  return !path.split("/").includes("..");
}

function allSafe(paths) {
  return Array.isArray(paths) && paths.length > 0 && paths.every(safeRelativePath);
}

function uniquePaths(files) {
  return [...new Set(files.flatMap((file) => [file.path, file.origPath].filter(Boolean)))];
}

export function makeGit(exec, options = {}) {
  const settings = {
    guard: null,
    commitTimeoutMs: COMMIT_TIMEOUT_MS,
    maxFiles: 0,
    trash: TRASH,
    ...options,
  };
  let committing = false;

  async function run(command, args, cwd, timeout) {
    const spawnOptions = {};
    if (cwd !== undefined) spawnOptions.cwd = cwd;
    if (timeout !== undefined) spawnOptions.timeout = timeout;
    try {
      return await exec(command, args, spawnOptions);
    } catch (error) {
      return { code: -1, stdout: "", stderr: String(error?.message ?? error) };
    }
  }

  const read = (repo, args) => run("git", [...READ_FLAGS, ...args], repo.root);

  async function guarded(repo) {
    if (!repo || typeof repo.root !== "string") return fail(READ_ONLY_ERROR);
    const resolved = await resolveRepoPaths(exec, repo.root).catch(() => null);
    if (resolved === null) return fail(READ_ONLY_ERROR);
    const fresh = { ...repo, ...resolved };
    if (!canWrite(fresh, settings.guard)) return fail(settings.guard?.refusal ?? READ_ONLY_ERROR);
    return { ok: true, repo: fresh };
  }

  async function writeBatches(repo, paths, build) {
    for (const part of chunks(paths)) {
      const result = await run("git", [LITERAL, ...build(part)], repo.realRoot);
      if (result.code !== 0) return fail(messageOf(result));
    }
    return { ok: true };
  }

  async function status(repo) {
    if (!repo || typeof repo.root !== "string") return fail("Invalid repository.");
    const result = await read(repo, [
      "status",
      "--porcelain=v2",
      "-z",
      "--branch",
      "--untracked-files=all",
    ]);
    if (result.code !== 0) return fail(messageOf(result));
    const parsed = parseStatusV2(result.stdout, { maxFiles: settings.maxFiles });
    const [staged, unstaged] = await Promise.all([
      read(repo, ["diff", "--cached", "--numstat", "-z"]),
      read(repo, ["diff", "--numstat", "-z"]),
    ]);
    const stats = {
      staged: staged.code === 0 ? parseNumstat(staged.stdout) : new Map(),
      unstaged: unstaged.code === 0 ? parseNumstat(unstaged.stdout) : new Map(),
    };
    const hidden = parsed.truncated ? { paths: [], truncated: true } : await ignored(repo);
    return {
      ok: true,
      branch: parsed.branch,
      files: applyNumstat(parsed.files, stats),
      truncated: parsed.truncated,
      ignored: hidden.paths,
      ignoredTruncated: hidden.truncated,
    };
  }

  async function ignored(repo) {
    if (!repo || typeof repo.root !== "string") return { paths: [], truncated: false };
    const result = await read(repo, [
      "ls-files",
      "--others",
      "--ignored",
      "--exclude-standard",
      "--directory",
      "--no-empty-directory",
      "-z",
    ]);
    if (result.code !== 0) return { paths: [], truncated: false };
    return parseIgnored(result.stdout);
  }

  function diffArgs(path, side, rev) {
    if (side === "commit") {
      if (!REV.test(String(rev))) return null;
      return ["show", ...DIFF_FLAGS, "--format=", rev, "--", path];
    }
    if (side === "untracked") return ["diff", ...DIFF_FLAGS, "--no-index", "--", "/dev/null", path];
    const base = DIFF_ARGS_BY_SIDE[side];
    if (!base) return null;
    return [...base, ...DIFF_FLAGS, "--", path];
  }

  async function diff(repo, path, side, rev = null) {
    if (!repo || typeof repo.root !== "string" || !safeRelativePath(path))
      return fail("Invalid path.");
    const args = diffArgs(path, side, rev);
    if (args === null) return fail("Unknown diff side.");
    const result = await run("git", [...READ_FLAGS, LITERAL, ...args], repo.root);
    const noIndexDifference = side === "untracked" && result.code === 1;
    if (result.code !== 0 && !noIndexDifference) return fail(messageOf(result));
    return { ok: true, text: result.stdout };
  }

  async function worktrees(repo) {
    if (!repo || typeof repo.root !== "string") return fail("Invalid repository.");
    const result = await read(repo, ["worktree", "list", "--porcelain", "-z"]);
    if (result.code !== 0) return fail(messageOf(result));
    return { ok: true, worktrees: parseWorktrees(result.stdout) };
  }

  async function log(repo, limit = LOG_LIMIT) {
    if (!repo || typeof repo.root !== "string") return fail("Invalid repository.");
    const count = Math.min(LOG_MAX, Math.max(1, Math.floor(Number(limit)) || LOG_LIMIT));
    const args = [
      "log",
      "--date-order",
      "-n",
      String(count),
      "--exclude=refs/stash",
      "--all",
      "--decorate=full",
      "--no-show-signature",
      LOG_FORMAT,
      "-z",
      "--",
    ];
    const result = await read(repo, args);
    if (result.code !== 0) return fail(messageOf(result));
    const commits = parseLog(result.stdout);
    return { ok: true, commits, truncated: commits.length >= count };
  }

  async function commitFiles(repo, rev) {
    if (!repo || typeof repo.root !== "string") return fail("Invalid repository.");
    if (!REV.test(String(rev))) return fail("Invalid revision.");
    const result = await read(repo, [
      "show",
      ...DIFF_FLAGS,
      "--name-status",
      "-z",
      "--format=",
      rev,
      "--",
    ]);
    if (result.code !== 0) return fail(messageOf(result));
    const files = parseNameStatus(result.stdout);
    return {
      ok: true,
      files: files.slice(0, COMMIT_FILES_MAX),
      truncated: files.length > COMMIT_FILES_MAX,
    };
  }

  async function stage(repo, paths) {
    if (!allSafe(paths)) return fail("Invalid path.");
    const check = await guarded(repo);
    if (!check.ok) return check;
    return writeBatches(check.repo, paths, (part) => ["add", "--", ...part]);
  }

  async function hasHead(repo) {
    const result = await run(
      "git",
      [...READ_FLAGS, "rev-parse", "--verify", "-q", "HEAD"],
      repo.realRoot
    );
    return result.code === 0;
  }

  async function unstage(repo, paths) {
    if (!allSafe(paths)) return fail("Invalid path.");
    const check = await guarded(repo);
    if (!check.ok) return check;
    const headed = await hasHead(check.repo);
    const build = (part) =>
      headed
        ? ["restore", "--staged", "--", ...part]
        : ["rm", "--cached", "-r", "-q", "--", ...part];
    return writeBatches(check.repo, paths, build);
  }

  async function verifiedUntracked(repo, paths) {
    const args = [
      ...READ_FLAGS,
      LITERAL,
      "ls-files",
      "--others",
      "--exclude-standard",
      "-z",
      "--",
      ...paths,
    ];
    const listed = await run("git", args, repo.realRoot);
    if (listed.code !== 0) return null;
    return new Set(listed.stdout.split("\0").filter(Boolean));
  }

  async function trashUntracked(repo, paths) {
    for (const part of chunks(paths)) {
      const known = await verifiedUntracked(repo, part);
      if (known === null) return fail("Could not verify the files are untracked.");
      const unknown = part.filter((path) => !known.has(path));
      if (unknown.length > 0) return fail(`Not an untracked file: ${unknown[0]}`);
      const result = await run(
        settings.trash,
        ["-s", ...part.map((path) => `${repo.realRoot}/${path}`)],
        repo.realRoot
      );
      if (result.code !== 0) return fail(messageOf(result));
    }
    return { ok: true };
  }

  async function discard(repo, files) {
    if (!Array.isArray(files) || files.length === 0) return fail("Invalid path.");
    if (files.some((file) => !safeRelativePath(file?.path))) return fail("Invalid path.");
    const offered = files.every((file) => file.group === "unstaged" || file.group === "untracked");
    if (!offered) return fail("Only unstaged and untracked changes can be discarded.");
    const check = await guarded(repo);
    if (!check.ok) return check;
    const tracked = uniquePaths(files.filter((file) => file.group === "unstaged"));
    const fresh = uniquePaths(files.filter((file) => file.group === "untracked"));
    const restored = await writeBatches(check.repo, tracked, (part) => [
      "restore",
      "--worktree",
      "--",
      ...part,
    ]);
    if (!restored.ok) return restored;
    return trashUntracked(check.repo, fresh);
  }

  async function jestRunning() {
    const result = await run("pgrep", ["-f", "jest"]);
    return result.code === 0;
  }

  async function runCommit(repo, text) {
    const staged = await run("git", ["diff", "--cached", "--quiet"], repo.realRoot);
    if (staged.code === 0) return fail("Nothing is staged.");
    if (staged.code !== 1) return fail(messageOf(staged));
    const result = await run(
      "git",
      ["commit", "-m", text],
      repo.realRoot,
      settings.commitTimeoutMs
    );
    if (result.code !== 0) return fail(messageOf(result));
    return { ok: true, output: result.stdout };
  }

  async function commit(repo, message) {
    const text = typeof message === "string" ? message.trim() : "";
    if (text === "" || text.length > MAX_MESSAGE) return fail("Write a commit message.");
    if (committing) return fail("A commit is already running.");
    committing = true;
    try {
      const check = await guarded(repo);
      if (!check.ok) return check;
      return await runCommit(check.repo, text);
    } finally {
      committing = false;
    }
  }

  return {
    setGuard: (guard) => {
      settings.guard = guard;
    },
    configure: (next) => Object.assign(settings, next),
    isCommitting: () => committing,
    status,
    ignored,
    diff,
    worktrees,
    log,
    commitFiles,
    stage,
    unstage,
    discard,
    commit,
    jestRunning,
  };
}
