import { buildTree, flattenList, flattenTree } from "./tree.js";

export const ALL_POCKET = "all";
export const MODES = ["tree", "list"];
const NO_CHANGES = "No changes";
const MISSING_FOLDER = "This folder no longer exists";

const SECTIONS = [
  { id: "staged", label: "STAGED", groups: ["staged"] },
  { id: "changes", label: "CHANGES", groups: ["unstaged", "untracked"] },
  { id: "merge", label: "MERGE", groups: ["conflict"] },
];

export const STATUS_TOKEN = {
  M: "amber",
  A: "mint",
  D: "red",
  R: "cyan",
  C: "cyan",
  U: "mint",
  T: "amber",
};
export const CONFLICT_LETTER = "!";

const SIDE_BY_GROUP = {
  staged: "staged",
  unstaged: "unstaged",
  untracked: "untracked",
  conflict: "unstaged",
};
export const STATUS_WORD = {
  M: "Modified",
  A: "Added",
  D: "Deleted",
  R: "Renamed",
  C: "Copied",
  U: "Untracked",
  T: "Type changed",
};
export const GROUP_WORD = {
  staged: "staged",
  unstaged: "not staged",
  untracked: "untracked",
  conflict: "merge conflict",
};
const SELECTABLE = ["repo", "section", "folder", "file"];

const ACTIONS = {
  staged: [{ id: "unstage", label: "Unstage" }],
  unstaged: [
    { id: "stage", label: "Stage" },
    { id: "discard", label: "Discard" },
  ],
  untracked: [
    { id: "stage", label: "Stage" },
    { id: "discard", label: "Discard" },
  ],
  conflict: [{ id: "stage", label: "Stage" }],
};

const SECTION_ACTIONS = {
  staged: [{ id: "unstage", label: "Unstage all" }],
  changes: [
    { id: "stage", label: "Stage all" },
    { id: "discard", label: "Discard all" },
  ],
  merge: [{ id: "stage", label: "Stage all" }],
};

export function isTop(repo) {
  return repo.kind === "repo" || repo.parentId === null;
}

function worktreesOf(repos, repo) {
  return repos.filter((candidate) => candidate.parentId === repo.id);
}

export function groupFor(repos, repo) {
  return [repo, ...worktreesOf(repos, repo)];
}

export function changeTotals(repos) {
  const sizes = repos.map((repo) => repo.files?.length ?? 0).filter((size) => size > 0);
  return { files: sizes.reduce((total, size) => total + size, 0), repos: sizes.length };
}

function countOf(repos, repo) {
  return groupFor(repos, repo).reduce((total, member) => total + member.files.length, 0);
}

export function pocketsOf(repos) {
  const tops = repos.filter(isTop);
  const all = { id: ALL_POCKET, label: "All", count: changeTotals(repos).files, repo: null };
  const items = tops.map((repo) => ({
    id: repo.id,
    label: repo.name,
    count: countOf(repos, repo),
    readOnly: repo.readOnly,
    species: repo.species,
    repo,
  }));
  return [all, ...items];
}

export function nextPocket(pockets, current, step) {
  const ids = pockets.map((pocket) => pocket.id);
  const index = ids.indexOf(current);
  if (index < 0) return ids[0];
  return ids[(index + step + ids.length) % ids.length];
}

export function validPocket(pockets, current) {
  if (pockets.some((pocket) => pocket.id === current)) return current;
  return ALL_POCKET;
}

function sectionFiles(repo, section) {
  return repo.files.filter((file) => section.groups.includes(file.group));
}

function sideOf(file) {
  return SIDE_BY_GROUP[file.group];
}

export function statusLetter(file) {
  if (file.group === "conflict") return CONFLICT_LETTER;
  return file.status;
}

export function statusToken(file) {
  if (file.group === "conflict") return "red";
  return STATUS_TOKEN[file.status] ?? "t2";
}

export function absolutePath(repo, file) {
  return `${repo.root}/${file.path}`;
}

export function openRequest(repo, file, preview = true) {
  return {
    kind: "diff",
    path: absolutePath(repo, file),
    repoId: repo.id,
    side: sideOf(file),
    rev: null,
    line: null,
    col: null,
    preview,
    split: null,
  };
}

export function pathsOf(files) {
  return [...new Set(files.flatMap((file) => [file.path, file.origPath].filter(Boolean)))];
}

export function branchLabel(repo) {
  if (repo.branch === null) return "no branch";
  return repo.branch;
}

export function syncLabel(repo) {
  const parts = [];
  if (repo.ahead > 0) parts.push(`↑${repo.ahead}`);
  if (repo.behind > 0) parts.push(`↓${repo.behind}`);
  return parts.join(" ");
}

function scopeKey(repo, section) {
  return `dir:${repo.id}:${section.id}:`;
}

function rawCollapsed(collapsed, prefix) {
  const raw = new Set();
  for (const key of collapsed) {
    if (key.startsWith(prefix)) raw.add(`folder:${key.slice(prefix.length)}`);
  }
  return raw;
}

function fileRow(repo, section, depth, row) {
  return {
    kind: "file",
    key: `file:${repo.id}:${row.file.group}:${row.file.path}`,
    repo,
    section,
    file: row.file,
    name: row.name,
    dir: row.dir,
    depth,
  };
}

function folderRow(repo, section, depth, row, prefix) {
  return {
    kind: "folder",
    key: `${prefix}${row.path}`,
    repo,
    section,
    name: row.name,
    path: row.path,
    count: row.count,
    expanded: row.expanded,
    depth,
  };
}

function listRows(repo, section, files, mode, collapsed, depth) {
  if (mode === "list") return flattenList(files).map((row) => fileRow(repo, section, depth, row));
  const prefix = scopeKey(repo, section);
  const rows = flattenTree(buildTree(files), rawCollapsed(collapsed, prefix));
  return rows.map((row) => {
    if (row.kind === "folder") return folderRow(repo, section, depth + row.depth, row, prefix);
    return fileRow(repo, section, depth + row.depth, row);
  });
}

function sectionRows(repo, section, state, depth) {
  const files = sectionFiles(repo, section);
  if (files.length === 0) return [];
  const key = `sec:${repo.id}:${section.id}`;
  const expanded = !state.collapsed.has(key);
  const head = {
    kind: "section",
    key,
    repo,
    section,
    label: section.label,
    count: files.length,
    expanded,
    depth,
  };
  if (!expanded) return [head];
  return [head, ...listRows(repo, section, files, state.mode, state.collapsed, depth + 1)];
}

function groupBody(repo, state, depth, alone) {
  if (repo.missing) return [{ kind: "note", key: `note:${repo.id}`, text: MISSING_FOLDER, depth }];
  if (repo.error !== null)
    return [{ kind: "error", key: `error:${repo.id}`, text: repo.error, depth }];
  if (repo.files.length === 0 && alone)
    return [{ kind: "note", key: `note:${repo.id}`, text: NO_CHANGES, depth }];
  return SECTIONS.flatMap((section) => sectionRows(repo, section, state, depth));
}

function groupRows(repo, state, depth, alone) {
  const key = `repo:${repo.id}`;
  const collapsible = repo.files.length > 0 || repo.error !== null || repo.missing;
  const expanded = !state.collapsed.has(key) && (collapsible || alone);
  const head = { kind: "repo", key, repo, depth, count: repo.files.length, expanded, collapsible };
  if (!expanded) return [head];
  return [head, ...groupBody(repo, state, depth + 1, alone)];
}

function pocketRepos(repos, pocket) {
  if (pocket === ALL_POCKET) return repos.filter(isTop);
  return repos.filter((repo) => repo.id === pocket);
}

export function buildRows(repos, state) {
  const alone = state.pocket !== ALL_POCKET;
  const rows = [];
  for (const top of pocketRepos(repos, state.pocket)) {
    rows.push(...groupRows(top, state, 0, alone));
    for (const tree of worktreesOf(repos, top)) rows.push(...groupRows(tree, state, 1, alone));
  }
  return rows;
}

export function isSelectable(row) {
  return SELECTABLE.includes(row.kind);
}

export function resolveSelection(rows, key) {
  const selectable = rows.filter(isSelectable);
  if (selectable.some((row) => row.key === key)) return key;
  return selectable[0]?.key ?? null;
}

export function moveSelection(rows, key, step) {
  const selectable = rows.filter(isSelectable);
  if (selectable.length === 0) return null;
  const index = selectable.findIndex((row) => row.key === key);
  if (index < 0) return selectable[0].key;
  const next = Math.min(selectable.length - 1, Math.max(0, index + step));
  return selectable[next].key;
}

export function rowFiles(row) {
  if (row.kind === "file") return [row.file];
  if (row.kind === "section") return sectionFiles(row.repo, row.section);
  if (row.kind === "folder")
    return sectionFiles(row.repo, row.section).filter((file) =>
      file.path.startsWith(`${row.path}/`)
    );
  return [];
}

const OPEN_ACTION = { id: "open", label: "Open file" };
const GRAPH_ACTION = { id: "graph", label: "Graph" };

export function rowActions(row) {
  if (row.kind === "repo") return [GRAPH_ACTION];
  const readOnly = row.repo?.readOnly === true;
  if (row.kind === "file" && readOnly) return [OPEN_ACTION];
  if (readOnly) return [];
  if (row.kind === "file") return [OPEN_ACTION, ...ACTIONS[row.file.group]];
  if (row.kind === "section") return SECTION_ACTIONS[row.section.id];
  if (row.kind === "folder") return SECTION_ACTIONS[row.section.id];
  return [];
}

export function commitTarget(repos, rows, selectedKey, pocket) {
  const row = rows.find((candidate) => candidate.key === selectedKey);
  if (row?.repo) return row.repo;
  if (pocket === ALL_POCKET) return null;
  return repos.find((repo) => repo.id === pocket) ?? null;
}

export function canCommit(repo) {
  if (!repo || repo.readOnly || repo.missing) return false;
  return repo.files.some((file) => file.group === "staged");
}

function describeFile(file) {
  const word = STATUS_WORD[file.status] ?? file.status;
  const stat = file.add === null ? "" : `  +${file.add} −${file.del}`;
  return `${file.path}\n${word}, ${GROUP_WORD[file.group]}${stat}`;
}

function describeRepo(repo) {
  const sync = syncLabel(repo);
  const upstream = repo.upstream === null ? "no upstream" : `${repo.upstream} ${sync}`.trim();
  return `${repo.root}\n${branchLabel(repo)}, ${upstream}`;
}

export function describeRow(row) {
  if (!row) return "";
  if (row.kind === "file") return describeFile(row.file);
  if (row.kind === "repo") return describeRepo(row.repo);
  if (row.kind === "section") return `${row.label}\n${row.count} files in ${row.repo.name}`;
  if (row.kind === "folder") return `${row.path}\n${row.count} files`;
  return "";
}

export function toggleCollapseAll(repos, collapsed) {
  const keys = repos.filter((repo) => repo.files.length > 0).map((repo) => `repo:${repo.id}`);
  if (keys.length > 0 && keys.every((key) => collapsed.has(key))) return new Set();
  return new Set(keys);
}
