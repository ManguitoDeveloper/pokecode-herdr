/** @public */
export const LANE_COLOR_COUNT = 8;
/** @public */
export const UNCOMMITTED_KEY = "uncommitted";
const LOG_FIELDS = 6;
const MAX_REFS = 3;

const MID = 0.5;
const HEAD_MARK = "HEAD -> ";
const TAG_MARK = "tag: ";
const REF_PREFIXES = [
  ["refs/heads/", "branch"],
  ["refs/remotes/", "remote"],
  ["refs/tags/", "tag"],
];
const REF_ORDER = { head: 0, branch: 1, remote: 2, tag: 3 };
const NAME_STATUS_PAIRS = ["R", "C"];

function pad(value) {
  return String(value).padStart(2, "0");
}

function stripPrefix(name, prefix) {
  if (name.startsWith(prefix)) return name.slice(prefix.length);
  return name;
}

function refOf(raw) {
  if (raw === "HEAD") return { kind: "head", name: "HEAD", detached: true };
  if (raw.startsWith(HEAD_MARK))
    return {
      kind: "head",
      name: stripPrefix(raw.slice(HEAD_MARK.length), "refs/heads/"),
      detached: false,
    };
  if (raw.startsWith(TAG_MARK))
    return { kind: "tag", name: stripPrefix(raw.slice(TAG_MARK.length), "refs/tags/") };
  for (const [prefix, kind] of REF_PREFIXES) {
    if (!raw.startsWith(prefix)) continue;
    const name = raw.slice(prefix.length);
    if (kind === "remote" && name.endsWith("/HEAD")) return null;
    return { kind, name };
  }
  return null;
}

/** @public */
export function parseRefs(text) {
  if (typeof text !== "string" || text === "") return [];
  return text
    .split(", ")
    .map((raw) => refOf(raw.trim()))
    .filter((ref) => ref !== null);
}

export function parseLog(stdout) {
  if (typeof stdout !== "string" || stdout === "") return [];
  const tokens = stdout.split("\0");
  if (tokens[tokens.length - 1] === "") tokens.pop();
  const commits = [];
  for (let index = 0; index + LOG_FIELDS <= tokens.length; index += LOG_FIELDS) {
    const [hash, parents, refs, author, at, subject] = tokens.slice(index, index + LOG_FIELDS);
    commits.push({
      hash,
      parents: parents.split(" ").filter(Boolean),
      refs: parseRefs(refs),
      author,
      at: Number(at),
      subject,
    });
  }
  return commits;
}

export function parseNameStatus(stdout) {
  if (typeof stdout !== "string") return [];
  const tokens = stdout.split("\0");
  const files = [];
  let index = 0;
  while (index < tokens.length) {
    const code = tokens[index];
    index += 1;
    if (code === "") continue;
    const status = code[0];
    if (NAME_STATUS_PAIRS.includes(status)) {
      const origPath = tokens[index];
      const path = tokens[index + 1];
      index += 2;
      if (origPath !== undefined && path !== undefined) files.push({ status, path, origPath });
      continue;
    }
    const path = tokens[index];
    index += 1;
    if (path !== undefined && path !== "") files.push({ status, path, origPath: null });
  }
  return files;
}

function isFree(pending) {
  return pending === null || pending === undefined;
}

function freeSlot(lanes) {
  const free = lanes.findIndex(isFree);
  if (free >= 0) return free;
  return lanes.length;
}

function segmentOf(kind, x0, y0, x1, y1, color, dashed = false) {
  return { kind, x0, y0, x1, y1, color, dashed };
}

function reach(segments, lane) {
  return segments.reduce(
    (most, segment) => Math.max(most, segment.x0 + 1, segment.x1 + 1),
    lane + 1
  );
}

/** @public */
export function layoutLanes(commits, options = {}) {
  const lanes = [];
  const colors = [];
  const rows = [];
  let painted = 0;
  let width = 0;

  const nextColor = () => {
    const color = painted % LANE_COLOR_COUNT;
    painted += 1;
    return color;
  };

  const claim = (hash) => {
    const slot = freeSlot(lanes);
    lanes[slot] = hash;
    colors[slot] = nextColor();
    return slot;
  };

  const trim = () => {
    while (lanes.length > 0 && isFree(lanes[lanes.length - 1])) lanes.pop();
    colors.length = lanes.length;
  };

  const place = (entry, dashed) => {
    const before = lanes.slice();
    const beforeColors = colors.slice();
    const hits = [];
    before.forEach((pending, slot) => {
      if (entry.hash !== null && pending === entry.hash) hits.push(slot);
    });
    const fresh = hits.length === 0;
    let lane = hits[0];
    let color = beforeColors[lane];
    if (fresh) {
      lane = freeSlot(lanes);
      lanes[lane] = null;
      color = nextColor();
    }
    const segments = [];
    before.forEach((pending, slot) => {
      if (isFree(pending)) return;
      if (hits.includes(slot)) {
        segments.push(segmentOf("in", slot, 0, lane, MID, beforeColors[slot]));
        return;
      }
      segments.push(segmentOf("pass", slot, 0, slot, 1, beforeColors[slot]));
    });
    for (const slot of hits) lanes[slot] = null;
    const [first, ...rest] = entry.parents;
    if (first !== undefined) {
      lanes[lane] = first;
      colors[lane] = color;
      segments.push(segmentOf("out", lane, MID, lane, 1, color, dashed));
    }
    for (const parent of rest) {
      let slot = lanes.indexOf(parent);
      if (slot < 0) slot = claim(parent);
      segments.push(segmentOf("out", lane, MID, slot, 1, colors[slot]));
    }
    trim();
    width = Math.max(width, reach(segments, lane));
    rows.push({
      kind: entry.kind,
      index: rows.length,
      hash: entry.hash,
      lane,
      color,
      tip: fresh,
      merge: entry.parents.length > 1,
      parents: entry.parents,
      segments,
    });
  };

  const head = options.uncommitted ?? null;
  if (head !== null && commits.some((commit) => commit.hash === head)) {
    place({ kind: "uncommitted", hash: null, parents: [head] }, true);
  }
  for (const commit of commits)
    place({ kind: "commit", hash: commit.hash, parents: commit.parents }, false);
  return { rows, width };
}

/** @public */
export function headHashOf(commits) {
  return commits.find((commit) => commit.refs.some((ref) => ref.kind === "head"))?.hash ?? null;
}

export function graphEntries(commits, options = {}) {
  let uncommitted = null;
  if (options.dirty === true) uncommitted = headHashOf(commits);
  const layout = layoutLanes(commits, { uncommitted });
  const byHash = new Map(commits.map((commit) => [commit.hash, commit]));
  const entries = layout.rows.map((row) => ({
    id: row.hash ?? UNCOMMITTED_KEY,
    row,
    commit: byHash.get(row.hash) ?? null,
  }));
  return { entries, width: layout.width };
}

export function laneX(lane, geometry) {
  const clamped = Math.min(lane, geometry.maxLanes - 1);
  return geometry.left + clamped * geometry.laneWidth + geometry.laneWidth / 2;
}

function yOf(fraction, geometry) {
  if (fraction <= 0) return 0;
  if (fraction >= 1) return geometry.rowHeight + 2 * geometry.overlap;
  return geometry.overlap + fraction * geometry.rowHeight;
}

export function strokeCommands(segment, geometry) {
  const x0 = laneX(segment.x0, geometry);
  const x1 = laneX(segment.x1, geometry);
  const y0 = yOf(segment.y0, geometry);
  const y1 = yOf(segment.y1, geometry);
  if (x0 === x1)
    return [
      ["M", x0, y0],
      ["L", x1, y1],
    ];
  const middle = (y0 + y1) / 2;
  return [
    ["M", x0, y0],
    ["C", x1, y1, x0, middle, x1, middle],
  ];
}

export function graphWidth(lanes, geometry) {
  const shown = Math.max(1, Math.min(lanes, geometry.maxLanes));
  return geometry.left * 2 + shown * geometry.laneWidth;
}

export function refChips(refs, limit = MAX_REFS) {
  const sorted = [...refs].sort((a, b) => REF_ORDER[a.kind] - REF_ORDER[b.kind]);
  return { shown: sorted.slice(0, limit), more: Math.max(0, sorted.length - limit) };
}

export function shortHash(hash) {
  if (typeof hash !== "string") return "";
  return hash.slice(0, 7);
}

export function formatWhen(seconds) {
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function isoOf(seconds) {
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString();
}

export function logSignature(commits) {
  return commits
    .map(
      (commit) => `${commit.hash}:${commit.refs.map((ref) => `${ref.kind}/${ref.name}`).join(",")}`
    )
    .join("|");
}
