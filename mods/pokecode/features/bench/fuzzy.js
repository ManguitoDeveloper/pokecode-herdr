const BASE = 16;
const BONUS_SEGMENT = 9;
const BONUS_WORD = 7;
const BONUS_CAMEL = 5;
const BONUS_NAME = 6;
const BONUS_CONSECUTIVE = 10;
const BONUS_CASE = 1;
const BONUS_NAME_EXACT = 60;
const BONUS_NAME_PREFIX = 24;
const FIRST_FACTOR = 2;
const GAP_PENALTY = 1;
const LENGTH_PENALTY = 0.02;
const WORD_BREAKS = "-_. ";
const LOWER = /[a-z]/;
const UPPER = /[A-Z]/;
const NONE = -Infinity;

export const DEFAULT_LIMIT = 50;

/** @public */
export function nameStartOf(path) {
  return path.lastIndexOf("/") + 1;
}

function normalizeQuery(query) {
  return String(query ?? "").replace(/\s+/g, "");
}

function isSubsequence(lower, needle) {
  let from = 0;
  for (const char of needle) {
    const at = lower.indexOf(char, from);
    if (at < 0) return false;
    from = at + 1;
  }
  return true;
}

function boundaryBonus(text, index) {
  if (index === 0) return BONUS_SEGMENT;
  const before = text[index - 1];
  if (before === "/") return BONUS_SEGMENT;
  if (WORD_BREAKS.includes(before)) return BONUS_WORD;
  if (LOWER.test(before) && UPPER.test(text[index])) return BONUS_CAMEL;
  return 0;
}

function matchGain(text, index, nameStart, query, at) {
  let factor = 1;
  if (at === 0) factor = FIRST_FACTOR;
  let gain = BASE + boundaryBonus(text, index) * factor;
  if (index >= nameStart) gain += BONUS_NAME;
  if (text[index] === query[at]) gain += BONUS_CASE;
  return gain;
}

function nameBonus(lowerName, needle) {
  if (lowerName === needle) return BONUS_NAME_EXACT;
  if (lowerName.startsWith(needle)) return BONUS_NAME_PREFIX;
  return 0;
}

function alignRow(text, lower, query, needle, at, previous) {
  const length = text.length;
  const nameStart = nameStartOf(text);
  const current = new Array(length).fill(NONE);
  const from = new Array(length).fill(-1);
  let anchor = NONE;
  let anchorFrom = -1;
  for (let index = 1; index < length; index += 1) {
    if (index >= 2 && previous[index - 2] + (index - 2) * GAP_PENALTY > anchor) {
      anchor = previous[index - 2] + (index - 2) * GAP_PENALTY;
      anchorFrom = index - 2;
    }
    if (lower[index] !== needle[at]) continue;
    let carry = anchor - (index - 1) * GAP_PENALTY;
    let source = anchorFrom;
    if (previous[index - 1] + BONUS_CONSECUTIVE >= carry) {
      carry = previous[index - 1] + BONUS_CONSECUTIVE;
      source = index - 1;
    }
    if (carry === NONE) continue;
    current[index] = carry + matchGain(text, index, nameStart, query, at);
    from[index] = source;
  }
  return { current, from };
}

function align(text, lower, query, needle, trace) {
  const nameStart = nameStartOf(text);
  let previous = new Array(text.length).fill(NONE);
  const links = [];
  for (let index = 0; index < text.length; index += 1) {
    if (lower[index] === needle[0]) previous[index] = matchGain(text, index, nameStart, query, 0);
  }
  for (let at = 1; at < needle.length; at += 1) {
    const row = alignRow(text, lower, query, needle, at, previous);
    previous = row.current;
    if (trace) links.push(row.from);
  }
  let best = NONE;
  let end = -1;
  for (let index = 0; index < previous.length; index += 1) {
    if (previous[index] > best) {
      best = previous[index];
      end = index;
    }
  }
  if (end < 0) return null;
  const positions = [];
  let cursor = end;
  for (let at = needle.length - 1; trace && at >= 0; at -= 1) {
    positions.unshift(cursor);
    if (at > 0) cursor = links[at - 1][cursor];
  }
  return { score: best, positions };
}

function scoreOf(path, lower, query, needle, trace) {
  const found = align(path, lower, query, needle, trace);
  if (found === null) return null;
  const bonus = nameBonus(lower.slice(nameStartOf(path)), needle);
  return { score: found.score + bonus - path.length * LENGTH_PENALTY, positions: found.positions };
}

function byRank(emptyQuery) {
  return (a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    if (emptyQuery || a.path === b.path) return a.index - b.index;
    if (a.path.length !== b.path.length) return a.path.length - b.path.length;
    if (a.path < b.path) return -1;
    return 1;
  };
}

export function rankAll(query, paths, limit = DEFAULT_LIMIT, boost = null) {
  const text = normalizeQuery(query);
  const needle = text.toLowerCase();
  const matches = [];
  paths.forEach((path, index) => {
    const lower = path.toLowerCase();
    if (needle !== "" && !isSubsequence(lower, needle)) return;
    let extra = 0;
    if (boost !== null) extra = boost(index);
    let scored = { score: 0 };
    if (needle !== "") scored = scoreOf(path, lower, text, needle, false);
    if (scored === null) return;
    matches.push({ index, path, score: scored.score + extra, positions: [] });
  });
  matches.sort(byRank(needle === ""));
  const rows = matches.slice(0, limit);
  if (needle === "") return { rows, total: matches.length };
  for (const row of rows)
    row.positions = scoreOf(row.path, row.path.toLowerCase(), text, needle, true).positions;
  return { rows, total: matches.length };
}

function pushRun(runs, text, hit) {
  const last = runs[runs.length - 1];
  if (last !== undefined && last.hit === hit) {
    last.text += text;
    return;
  }
  runs.push({ text, hit });
}

function runsOf(path, start, end, marked) {
  const runs = [];
  for (let index = start; index < end; index += 1) pushRun(runs, path[index], marked.has(index));
  return runs;
}

export function highlightRuns(path, positions) {
  const marked = new Set(positions);
  const nameStart = nameStartOf(path);
  const dirEnd = Math.max(0, nameStart - 1);
  return {
    dir: runsOf(path, 0, dirEnd, marked),
    name: runsOf(path, nameStart, path.length, marked),
  };
}
