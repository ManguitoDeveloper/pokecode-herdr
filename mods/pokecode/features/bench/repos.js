/** @public */
export const FILE_STATUSES = ["M", "A", "D", "R", "C", "U", "T"];

/** @public */
export const IGNORED_CAP = 2000;

const GIT_SUFFIX = "/.git";
const HEADS = "refs/heads/";
const FIELD_COUNTS = { 1: 8, 2: 9, u: 10 };

const BRANCH_FIELDS = {
  "branch.oid": (branch, value) => {
    branch.oid = value === "(initial)" ? null : value;
  },
  "branch.head": (branch, value) => {
    branch.detached = value === "(detached)";
    branch.name = branch.detached ? null : value;
  },
  "branch.upstream": (branch, value) => {
    branch.upstream = value;
  },
  "branch.ab": (branch, value) => {
    const [ahead, behind] = value.split(" ");
    branch.ahead = Math.abs(Number(ahead));
    branch.behind = Math.abs(Number(behind));
  },
};

const WORKTREE_LINES = {
  worktree: (entry, value) => {
    entry.path = value;
  },
  HEAD: (entry, value) => {
    entry.head = value;
  },
  branch: (entry, value) => {
    entry.branch = value.startsWith(HEADS) ? value.slice(HEADS.length) : value;
  },
  detached: (entry) => {
    entry.detached = true;
  },
  bare: (entry) => {
    entry.bare = true;
  },
  locked: (entry, value) => {
    entry.locked = true;
    entry.lockReason = value === "" ? null : value;
  },
  prunable: (entry, value) => {
    entry.prunable = true;
    entry.prunableReason = value === "" ? null : value;
  },
};

function emptyBranch() {
  return { name: null, oid: null, detached: false, upstream: null, ahead: 0, behind: 0 };
}

function emptyWorktree() {
  return {
    path: null,
    head: null,
    branch: null,
    detached: false,
    bare: false,
    locked: false,
    lockReason: null,
    prunable: false,
    prunableReason: null,
    main: false,
  };
}

function makeFile(path, origPath, group, status) {
  return { path, origPath, group, status, add: null, del: null, binary: false };
}

function splitFields(record, count) {
  const fields = [];
  let rest = record;
  for (let index = 0; index < count; index += 1) {
    const at = rest.indexOf(" ");
    if (at < 0) return null;
    fields.push(rest.slice(0, at));
    rest = rest.slice(at + 1);
  }
  return { fields, path: rest };
}

function sideRows(xy, path, origPath) {
  const rows = [];
  const sides = [
    ["staged", xy[0]],
    ["unstaged", xy[1]],
  ];
  for (const [group, letter] of sides) {
    if (!FILE_STATUSES.includes(letter)) continue;
    const moved = letter === "R" || letter === "C";
    rows.push(makeFile(path, moved ? origPath : null, group, letter));
  }
  return rows;
}

function entryRows(record, next) {
  const kind = record[0];
  const split = splitFields(record, FIELD_COUNTS[kind]);
  if (split === null) return { rows: [], consumed: 1 };
  if (kind === "u") return { rows: [makeFile(split.path, null, "conflict", "U")], consumed: 1 };
  if (kind === "2")
    return { rows: sideRows(split.fields[1], split.path, next || null), consumed: 2 };
  return { rows: sideRows(split.fields[1], split.path, null), consumed: 1 };
}

export function parseStatusV2(stdout, options = {}) {
  const branch = emptyBranch();
  let files = [];
  const records = stdout.split("\0");
  let index = 0;
  while (index < records.length) {
    const record = records[index];
    if (record.startsWith("# ")) {
      const [key, ...value] = record.slice(2).split(" ");
      BRANCH_FIELDS[key]?.(branch, value.join(" "));
      index += 1;
      continue;
    }
    if (record.startsWith("? ")) {
      files.push(makeFile(record.slice(2), null, "untracked", "U"));
      index += 1;
      continue;
    }
    if (record.startsWith("1 ") || record.startsWith("2 ") || record.startsWith("u ")) {
      const { rows, consumed } = entryRows(record, records[index + 1]);
      files.push(...rows);
      index += consumed;
      continue;
    }
    index += 1;
  }
  const max = options.maxFiles ?? 0;
  const truncated = max > 0 && files.length > max;
  if (truncated) files = files.slice(0, max);
  return { branch, files, truncated };
}

export function parseNumstat(stdout) {
  const stats = new Map();
  const records = stdout.split("\0");
  let index = 0;
  while (index < records.length) {
    const match = /^(-|\d+)\t(-|\d+)\t([\s\S]*)$/.exec(records[index]);
    if (match === null) {
      index += 1;
      continue;
    }
    const binary = match[1] === "-";
    const add = binary ? 0 : Number(match[1]);
    const del = binary ? 0 : Number(match[2]);
    if (match[3] === "") {
      stats.set(records[index + 2], { add, del, binary, origPath: records[index + 1] });
      index += 3;
      continue;
    }
    stats.set(match[3], { add, del, binary, origPath: null });
    index += 1;
  }
  return stats;
}

export function applyNumstat(files, { staged = new Map(), unstaged = new Map() } = {}) {
  const byGroup = { staged, unstaged };
  return files.map((file) => {
    const stat = byGroup[file.group]?.get(file.path);
    if (stat === undefined) return file;
    return { ...file, add: stat.add, del: stat.del, binary: stat.binary };
  });
}

export function parseWorktrees(stdout) {
  const entries = [];
  let current = null;
  for (const record of stdout.split("\0")) {
    if (record === "") {
      current = null;
      continue;
    }
    const at = record.indexOf(" ");
    const key = at < 0 ? record : record.slice(0, at);
    const value = at < 0 ? "" : record.slice(at + 1);
    if (key === "worktree") {
      current = emptyWorktree();
      current.main = entries.length === 0;
      entries.push(current);
    }
    if (current !== null) WORKTREE_LINES[key]?.(current, value);
  }
  return entries;
}

export function byNameThenRoot(a, b) {
  const left = a.name.toLowerCase();
  const right = b.name.toLowerCase();
  if (left !== right) return left < right ? -1 : 1;
  if (a.root === b.root) return 0;
  return a.root < b.root ? -1 : 1;
}

function inNodeModules(root) {
  return `${root}/`.includes("/node_modules/");
}

export function parseDiscovery(stdout) {
  const roots = new Map();
  for (const record of stdout.split("\0")) {
    if (!record.startsWith("/") || !record.endsWith(GIT_SUFFIX)) continue;
    const root = record.slice(0, -GIT_SUFFIX.length);
    if (inNodeModules(root)) continue;
    roots.set(root, { root, name: root.slice(root.lastIndexOf("/") + 1) });
  }
  return [...roots.values()].sort(byNameThenRoot);
}

export function parseIgnored(stdout, cap = IGNORED_CAP) {
  const paths = stdout.split("\0").filter((path) => path !== "");
  if (paths.length > cap) return { paths: [], truncated: true };
  return { paths, truncated: false };
}

export function dropNestedRoots(entries) {
  return entries.filter(
    (entry) =>
      !inNodeModules(entry.root) &&
      !entries.some((other) => other !== entry && entry.root.startsWith(`${other.root}/`))
  );
}

export function normalizePath(path) {
  const parts = [];
  for (const part of String(path).split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return `/${parts.join("/").toLowerCase()}`;
}

export function makeRepo(root, overrides = {}) {
  return {
    id: normalizePath(root),
    root,
    name: root.slice(root.lastIndexOf("/") + 1),
    kind: "repo",
    parentId: null,
    branch: null,
    detached: false,
    upstream: null,
    ahead: 0,
    behind: 0,
    readOnly: true,
    missing: false,
    files: [],
    truncated: false,
    ignored: [],
    ignoredTruncated: false,
    error: null,
    species: null,
    realRoot: null,
    realCommonDir: null,
    ...overrides,
  };
}

function isInside(child, parent) {
  if (parent === "/") return true;
  return child === parent || child.startsWith(`${parent}/`);
}

function absolute(path) {
  if (typeof path !== "string" || !path.startsWith("/")) return null;
  return normalizePath(path);
}

export function canWrite(repo, config) {
  if (!repo || repo.missing) return false;
  const protectedRoots = config?.protectedRoots;
  if (!Array.isArray(protectedRoots)) return false;
  const realRoot = absolute(repo.realRoot);
  const realCommonDir = absolute(repo.realCommonDir);
  if (realRoot === null || realCommonDir === null) return false;
  const candidates = [realRoot, realCommonDir, absolute(repo.root)].filter((path) => path !== null);
  for (const entry of protectedRoots) {
    const guarded = absolute(entry);
    if (guarded === null) return false;
    if (candidates.some((path) => isInside(path, guarded))) return false;
    if (isInside(guarded, realRoot)) return false;
  }
  return true;
}

export function canSave(repo, config, realTarget) {
  if (!canWrite(repo, config)) return false;
  const target = absolute(realTarget);
  const root = absolute(repo.realRoot);
  if (target === null || target === root || !isInside(target, root)) return false;
  return !target
    .slice(root.length + 1)
    .split("/")
    .includes(".git");
}

function firstLine(stdout) {
  return stdout.replace(/\n$/, "");
}

async function realpath(exec, path) {
  const result = await exec("/bin/realpath", ["--", path]);
  if (result.code !== 0) return null;
  const resolved = firstLine(result.stdout);
  return resolved === "" ? null : resolved;
}

export async function resolveRepoPaths(exec, root) {
  const realRoot = await realpath(exec, root);
  if (realRoot === null) return { realRoot: null, realCommonDir: null, missing: true };
  const common = await exec("git", [
    "-C",
    realRoot,
    "--no-optional-locks",
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir",
  ]);
  if (common.code !== 0) return { realRoot, realCommonDir: null, missing: false };
  return {
    realRoot,
    realCommonDir: await realpath(exec, firstLine(common.stdout)),
    missing: false,
  };
}

const isName = (entry) => typeof entry === "string" && entry !== "";

function guardProblem(config, entries) {
  if (typeof config.writesBlocked === "string") return config.writesBlocked;
  if (config.writesBlocked) return "the settings are not loaded yet";
  if (!Array.isArray(entries) || !entries.every(isName))
    return "readOnlyRepos must be a list of folder names";
  const tilde = entries.find((entry) => entry.startsWith("~"));
  if (tilde !== undefined) return `readOnlyRepos needs a full path instead of ${tilde}`;
  const workspace = config.workspaceRoot ?? "";
  if (typeof workspace !== "string" || (workspace !== "" && !workspace.startsWith("/")))
    return "workspaceRoot must be a full path";
  if (workspace === "" && !entries.every((entry) => entry.startsWith("/")))
    return "readOnlyRepos needs workspaceRoot to find a folder name";
  return null;
}

const literalOf = (workspace, entry) => (entry.startsWith("/") ? entry : `${workspace}/${entry}`);

async function isFolder(exec, path) {
  const found = await exec("/bin/test", ["-d", path]).catch(() => null);
  return found?.code === 0;
}

async function folderProblem(exec, workspace, entries) {
  if (workspace && !(await isFolder(exec, workspace)))
    return `workspaceRoot names a folder that does not exist: ${workspace}`;
  for (const entry of entries) {
    if (!(await isFolder(exec, literalOf(workspace, entry))))
      return `readOnlyRepos names a folder that does not exist: ${entry}`;
  }
  return null;
}

export async function loadGuardConfig(exec, config) {
  const entries = config.readOnlyRepos === undefined ? [] : config.readOnlyRepos;
  const workspace = config.workspaceRoot;
  const problem = guardProblem(config, entries) ?? (await folderProblem(exec, workspace, entries));
  if (problem !== null)
    return {
      ...config,
      protectedRoots: null,
      refusal: `Saving and committing are off: ${problem}.`,
    };
  const roots = new Set();
  for (const entry of new Set(entries)) {
    const literal = literalOf(workspace, entry);
    roots.add(normalizePath(literal));
    const resolved = await resolveRepoPaths(exec, literal);
    if (resolved.realRoot !== null) roots.add(normalizePath(resolved.realRoot));
    if (resolved.realCommonDir !== null) roots.add(normalizePath(resolved.realCommonDir));
  }
  return { ...config, protectedRoots: [...roots] };
}

function stableHash(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

export function speciesFor(repo, config, speciesIds) {
  const ids = [...(speciesIds ?? [])].sort();
  const configured = config?.repoSpecies?.[repo.name];
  if (typeof configured === "string" && ids.includes(configured)) return configured;
  if (ids.length === 0) return null;
  return ids[stableHash(String(repo.name).toLowerCase()) % ids.length];
}
