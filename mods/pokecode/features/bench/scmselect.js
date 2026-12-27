import { pathsOf, rowFiles } from "./scmmodel.js";
import { plural } from "./viewerkit.js";

export const OPEN_LIMIT = 10;

const WRITE_GROUPS = {
  stage: ["unstaged", "untracked", "conflict"],
  unstage: ["staged"],
  discard: ["unstaged", "untracked"],
};

const WRITE_LABELS = { stage: "Stage", unstage: "Unstage", discard: "Discard" };
const WRITE_ORDER = ["stage", "unstage", "discard"];

function entryKey(repo, file) {
  return `${repo.id}\u0000${file.group}\u0000${file.path}`;
}

/** @public */
export function entriesOf(rows) {
  const seen = new Set();
  const entries = [];
  for (const row of rows) {
    for (const file of rowFiles(row)) {
      const key = entryKey(row.repo, file);
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({ repo: row.repo, file });
    }
  }
  return entries;
}

export function writeGroups(rows, action) {
  const groups = new Map();
  for (const { repo, file } of entriesOf(rows)) {
    if (repo.readOnly === true || !WRITE_GROUPS[action].includes(file.group)) continue;
    if (!groups.has(repo.id)) groups.set(repo.id, { repo, files: [] });
    groups.get(repo.id).files.push(file);
  }
  return [...groups.values()];
}

function groupPaths(group) {
  return pathsOf(group.files);
}

export function filesOfGroups(groups) {
  return groups.flatMap((group) => group.files);
}

export function openTargets(rows) {
  return rows.filter((row) => row.kind === "file" && row.file.status !== "D");
}

export function selectionActions(rows) {
  const open = openTargets(rows).length;
  const actions = [];
  if (open > 0) actions.push({ id: "open", label: `Open ${plural(open, "file")}` });
  for (const id of WRITE_ORDER) {
    const count = filesOfGroups(writeGroups(rows, id)).length;
    if (count > 0) actions.push({ id, label: `${WRITE_LABELS[id]} ${plural(count, "file")}` });
  }
  return actions;
}

export function writeArgument(action, group) {
  if (action === "discard") return group.files;
  return groupPaths(group);
}

export function describeSelection(rows) {
  const entries = entriesOf(rows);
  if (entries.length === 0) return `${plural(rows.length, "row")} selected\n`;
  const repos = new Set(entries.map((entry) => entry.repo.id)).size;
  return `${plural(entries.length, "file")} selected\nin ${plural(repos, "repo")}`;
}
