import {
  DAY_MS,
  IMAGE_TYPES,
  MEGABYTE,
  listArgv,
  parseListing,
  parseRecords,
  planCachePrune,
  mergeSources,
  cacheKey,
} from "./gallerymodel.js";
import { makeThumbnail } from "./media.js";
import { readyKeys, thumbName } from "./gallerystate.js";

const DEFAULTS = "/usr/bin/defaults";
const MKDIR = "/bin/mkdir";
const MOVE = "/bin/mv";
const REMOVE = "/bin/rm";
const LOCATION_ARGS = ["read", "com.apple.screencapture", "location"];
const LIST_TIMEOUT_MS = 20000;
const REMOVE_CHUNK = 200;
const CONTROL = /[\x00-\x1f\x7f]/;
const DENIED = /operation not permitted|not authorized|permission denied/i;
const MISSING = /no such file/i;

const SOURCE_LABELS = { screenshots: "Screenshots", downloads: "Downloads" };

/** @public */
export const DEFAULT_GALLERY = {
  screenshotsFallback: "~/Desktop",
  downloads: "~/Downloads",
  types: IMAGE_TYPES,
  maxItems: 300,
  boxSize: 24,
  maxBytes: 50 * 1024 * 1024,
  thumbConcurrency: 3,
  cacheMaxDays: 14,
  cacheMaxMegabytes: 500,
};

const COUNT_KEYS = [
  "maxItems",
  "boxSize",
  "maxBytes",
  "thumbConcurrency",
  "cacheMaxDays",
  "cacheMaxMegabytes",
];
const PATH_KEYS = ["screenshotsFallback", "downloads"];

const ERROR_TEXT = {
  denied: (source) =>
    `Cannot read ${source.label}. Allow Herdr under System Settings > Privacy & Security > Files & Folders (or Full Disk Access).`,
  missing: (source) => `${source.label} folder not found: ${source.dir}`,
  failed: (source) => `Could not list ${source.label} (${source.dir}).`,
};

export function normalizeGallery(parsed) {
  const gallery = { ...DEFAULT_GALLERY };
  if (!parsed || typeof parsed !== "object") return gallery;
  for (const key of COUNT_KEYS) {
    if (Number.isInteger(parsed[key]) && parsed[key] > 0) gallery[key] = parsed[key];
  }
  for (const key of PATH_KEYS) {
    if (typeof parsed[key] === "string" && parsed[key] !== "") gallery[key] = parsed[key];
  }
  if (Array.isArray(parsed.types)) {
    const types = parsed.types.filter((type) => IMAGE_TYPES.includes(type));
    if (types.length > 0) gallery.types = types;
  }
  return gallery;
}

export function describeErrors(sources) {
  return sources
    .filter((source) => source.error !== null)
    .map((source) => ERROR_TEXT[source.error](source));
}

export function touchesTop(paths, dir) {
  return paths.some((path) => path === dir || path.slice(0, path.lastIndexOf("/")) === dir);
}

async function attempt(exec, argv, timeout = LIST_TIMEOUT_MS) {
  try {
    return await exec(argv[0], argv.slice(1), { timeout });
  } catch {
    return { code: -1, stdout: "", stderr: "" };
  }
}

/** @public */
export function expandHome(path, home) {
  const text = String(path ?? "").trim();
  if (text === "~") return home;
  if (text.startsWith("~/")) return `${home}/${text.slice(2)}`;
  return text;
}

function tidy(path) {
  if (path.length > 1) return path.replace(/\/+$/, "");
  return path;
}

/** @public */
export async function screenshotDir(exec, home, fallback = "~/Desktop") {
  const result = await attempt(exec, [DEFAULTS, ...LOCATION_ARGS]);
  const found = tidy(expandHome(result.stdout, home));
  if (result.code === 0 && found.startsWith("/")) return found;
  return tidy(expandHome(fallback, home));
}

/** @public */
export function sourceList(screenshots, downloads) {
  const sources = [{ id: "screenshots", label: SOURCE_LABELS.screenshots, dir: screenshots }];
  if (downloads !== screenshots)
    sources.push({ id: "downloads", label: SOURCE_LABELS.downloads, dir: downloads });
  return sources;
}

/** @public */
export function failureOf(result, found) {
  if (found > 0) return null;
  if (DENIED.test(result.stderr)) return "denied";
  if (MISSING.test(result.stderr)) return "missing";
  if (result.code !== 0) return "failed";
  return null;
}

function direct(item, dir) {
  return item.path === `${dir}/${item.name}` && !CONTROL.test(item.name);
}

/** @public */
export async function listSource(exec, source, types = IMAGE_TYPES) {
  const result = await attempt(exec, listArgv(source.dir));
  const items = parseListing(result.stdout, source.id).filter(
    (item) => types.includes(item.ext) && direct(item, source.dir)
  );
  return { ...source, items, error: failureOf(result, items.length) };
}

export async function loadSources(exec, { home, gallery }) {
  const screenshots = await screenshotDir(exec, home, gallery.screenshotsFallback);
  const downloads = tidy(expandHome(gallery.downloads, home));
  const listed = await Promise.all(
    sourceList(screenshots, downloads).map((source) => listSource(exec, source, gallery.types))
  );
  return { sources: listed, items: mergeSources(listed, gallery.maxItems) };
}

async function openCache(exec, dir, now, limits) {
  await attempt(exec, [MKDIR, "-m", "700", "-p", dir.slice(0, dir.lastIndexOf("/"))]);
  await attempt(exec, [MKDIR, "-m", "700", "-p", dir]);
  const listing = await attempt(exec, listArgv(dir, null));
  const entries = parseRecords(listing.stdout);
  const doomed = planCachePrune(entries, dir, now, limits);
  for (let from = 0; from < doomed.length; from += REMOVE_CHUNK) {
    await attempt(exec, [REMOVE, "-f", "--", ...doomed.slice(from, from + REMOVE_CHUNK)]);
  }
  const gone = new Set(doomed);
  return { entries: entries.filter((entry) => !gone.has(entry.path)), removed: doomed.length };
}

export async function pruneCache(exec, dir, gallery, now) {
  const limits = {
    maxAgeMs: gallery.cacheMaxDays * DAY_MS,
    maxBytes: gallery.cacheMaxMegabytes * MEGABYTE,
  };
  const { removed } = await openCache(exec, dir, now, limits);
  return removed;
}

export class ThumbPool {
  constructor({ exec, dir, size, concurrency, maxBytes, onChange }) {
    this.exec = exec;
    this.dir = dir;
    this.size = size;
    this.concurrency = concurrency;
    this.maxBytes = maxBytes;
    this.onChange = onChange;
    this.ready = new Set();
    this.failed = new Set();
    this.flying = new Set();
    this.queue = [];
  }

  async open(now, limits = {}) {
    const { entries, removed } = await openCache(this.exec, this.dir, now, limits);
    for (const key of readyKeys(entries)) this.ready.add(key);
    return removed;
  }

  has(item) {
    return this.ready.has(cacheKey(item));
  }

  skipped(item) {
    return item.size > this.maxBytes || this.failed.has(cacheKey(item));
  }

  want(items) {
    const keys = new Set();
    this.queue = items.filter((item) => {
      const key = cacheKey(item);
      if (keys.has(key)) return false;
      keys.add(key);
      return !this.ready.has(key) && !this.flying.has(key) && !this.skipped(item);
    });
    this.pump();
  }

  pump() {
    while (this.flying.size < this.concurrency && this.queue.length > 0) {
      const item = this.queue.shift();
      this.flying.add(cacheKey(item));
      this.build(item);
    }
  }

  async build(item) {
    const key = cacheKey(item);
    const partial = `${this.dir}/${key}.partial.png`;
    const final = `${this.dir}/${thumbName(key)}`;
    let made = (await makeThumbnail(this.exec, item.path, partial, this.size)) !== null;
    if (made) made = (await attempt(this.exec, [MOVE, "-f", partial, final])).code === 0;
    if (!made) await attempt(this.exec, [REMOVE, "-f", "--", partial]);
    this.flying.delete(key);
    if (made) this.ready.add(key);
    if (!made) this.failed.add(key);
    this.onChange();
    this.pump();
  }
}
