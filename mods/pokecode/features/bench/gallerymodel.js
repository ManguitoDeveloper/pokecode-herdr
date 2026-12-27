export const IMAGE_TYPES = ["png", "jpg", "jpeg", "gif", "webp", "heic", "tiff", "bmp", "svg"];

export const BOX_SIZE = 24;
const MAX_ITEMS = 300;
const CACHE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const CACHE_MAX_BYTES = 500 * 1024 * 1024;

export const DAY_MS = 24 * 60 * 60 * 1000;
export const MEGABYTE = 1024 * 1024;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

function splitRecords(stdout) {
  const text = String(stdout ?? "");
  const separator = text.includes("\0") ? "\0" : "\n";
  return text.split(separator).filter((record) => record.length > 0);
}

function parseRecord(record) {
  const first = record.indexOf("\t");
  const second = record.indexOf("\t", first + 1);
  if (first < 0 || second < 0) return null;
  const seconds = Number(record.slice(0, first));
  const size = Number(record.slice(first + 1, second));
  const path = record.slice(second + 1);
  if (!Number.isFinite(seconds) || !Number.isFinite(size) || path === "") return null;
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  const ext = dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
  return { path, name, ext, mtime: seconds * 1000, size };
}

function newestFirst(left, right) {
  if (left.mtime !== right.mtime) return right.mtime - left.mtime;
  if (left.name === right.name) return 0;
  return left.name < right.name ? -1 : 1;
}

function startOfDay(time) {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function parseRecords(stdout) {
  return splitRecords(stdout)
    .map(parseRecord)
    .filter((item) => item !== null);
}

export function parseListing(stdout, source = null) {
  return parseRecords(stdout)
    .filter((item) => IMAGE_TYPES.includes(item.ext) && !item.name.startsWith("."))
    .map((item) => ({ ...item, source }))
    .sort(newestFirst);
}

export function listArgv(dir, maxDepth = 1) {
  const depth = Number.isInteger(maxDepth) ? ["-maxdepth", String(maxDepth)] : [];
  return [
    "/usr/bin/find",
    dir,
    ...depth,
    "-type",
    "f",
    "-exec",
    "/usr/bin/stat",
    "-f",
    "%m%t%z%t%N",
    "{}",
    "+",
  ];
}

export function mergeSources(sources, max = MAX_ITEMS) {
  const merged = [];
  for (const source of sources) {
    for (const item of source.items) merged.push({ ...item, source: source.id });
  }
  return merged.sort(newestFirst).slice(0, max);
}

export function filterItems(items, { source = "all", query = "" } = {}) {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    if (source !== "all" && item.source !== source) return false;
    const name = item.name.toLowerCase();
    return words.every((word) => name.includes(word));
  });
}

function dayName(time, now) {
  const days = Math.round((startOfDay(now) - startOfDay(time)) / DAY_MS);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  const date = new Date(time);
  const label = `${MONTHS[date.getMonth()]} ${date.getDate()}`;
  if (date.getFullYear() === new Date(now).getFullYear()) return label;
  return `${label}, ${date.getFullYear()}`;
}

export function buildBoxes(items, size = BOX_SIZE, now = Date.now()) {
  const per = Math.max(1, Math.floor(size));
  const sorted = [...items].sort(newestFirst);
  const boxes = [];
  for (let from = 0; from < sorted.length; from += per) {
    const chunk = sorted.slice(from, from + per);
    boxes.push({ number: boxes.length + 1, name: dayName(chunk[0].mtime, now), items: chunk });
  }
  return boxes;
}

export function cacheKey(item) {
  const text = `${item.path}\0${item.mtime}\0${item.size}`;
  let hash = FNV_OFFSET;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), FNV_PRIME) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function planCachePrune(entries, root, now = Date.now(), limits = {}) {
  const maxAge = limits.maxAgeMs ?? CACHE_MAX_AGE_MS;
  const maxBytes = limits.maxBytes ?? CACHE_MAX_BYTES;
  const prefix = `${root.replace(/\/+$/, "")}/`;
  const inside = entries.filter(
    (entry) => entry.path.startsWith(prefix) && !entry.path.split("/").includes("..")
  );
  const oldestFirst = [...inside].sort((left, right) => left.mtime - right.mtime);
  const doomed = oldestFirst.filter((entry) => now - entry.mtime > maxAge);
  const kept = oldestFirst.filter((entry) => now - entry.mtime <= maxAge);
  let total = kept.reduce((sum, entry) => sum + entry.size, 0);
  for (const entry of kept) {
    if (total <= maxBytes) break;
    doomed.push(entry);
    total -= entry.size;
  }
  return doomed.map((entry) => entry.path);
}
