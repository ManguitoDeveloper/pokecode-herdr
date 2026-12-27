import {
  attempt,
  gate,
  parseStat,
  statArgv,
  succeeded,
} from "../../../composer/components/attach/attach.js";
import { cacheKey } from "../../../bench/gallerymodel.js";
import { pruneCache } from "../../../bench/galleryio.js";
import { parseHexBytes } from "../../../bench/guard.js";
import {
  displayCopyArgv,
  parseSipsSize,
  reveal,
  sizeArgv,
  thumbnailArgv,
} from "../../../bench/media.js";
import { fileRef } from "../../../bench/refs.js";
import {
  MAX_IMAGE_BYTES,
  THUMB_EDGE,
  VIEW_EDGE,
  baseName,
  freshIndex,
  imagesFor,
  itemRefs,
  mergeScan,
  parseScan,
  refSignature,
  settled,
  sniffImage,
  wantsMedia,
  wantsScan,
} from "./images.model.js";

const CONCURRENCY = 3;
export const RETRY_MS = 1500;
const MAX_INDEXES = 6;
const MAX_REMEMBERED = 800;
const CACHE_LIMITS = Object.freeze({ cacheMaxDays: 14, cacheMaxMegabytes: 300 });

const PYTHON = "/usr/bin/python3";
const OD = "/usr/bin/od";
const TEST = "/bin/test";
const MKDIR = "/bin/mkdir";
const MOVE = "/bin/mv";
const REMOVE = "/bin/rm";
const GENERIC_NAME = /^image-(\d+)$/;

export function scanArgv(tool, transcript, blobs, offset) {
  return [PYTHON, "-I", "-B", tool, transcript, blobs, "--from", String(offset)];
}

export function sniffArgv(path) {
  return [OD, "-An", "-tx1", "-N16", path];
}

export function copyArgv(source, out, dims, edge) {
  if (Math.max(dims.width, dims.height) > edge) return thumbnailArgv(source, out, edge);
  return displayCopyArgv(source, out, null);
}

export function tileName(item, index) {
  const given = item.images?.[index]?.name;
  if (typeof given === "string" && given !== "" && !GENERIC_NAME.test(given)) return given;
  return `Image ${index + 1}`;
}

function fileSource(path) {
  return { key: `file:${path}`, kind: "file", path, name: baseName(path) };
}

function blobSource(image, name) {
  return { key: `blob:${image.hash}`, kind: "blob", path: image.path, name };
}

function placeholder(kind, id, index, name) {
  return { key: `${kind}:${id}:${index}`, kind, name };
}

function trimmed(map) {
  if (map.size <= MAX_REMEMBERED) return;
  for (const key of [...map.keys()].slice(0, map.size - MAX_REMEMBERED)) map.delete(key);
}

export function createChatImages({
  exec,
  home,
  root,
  appHome,
  tool,
  guard,
  timer,
  onChange,
  now = Date.now,
}) {
  const dirs = { root, thumbs: `${root}/thumbs`, blobs: `${root}/blobs` };
  const entries = new Map();
  const stems = new Map();
  const plans = new Map();
  const shown = new Map();
  const indexes = new Map();
  const limited = gate(CONCURRENCY);
  let prepared = null;
  let last = null;
  let scheduled = false;
  let syncing = false;

  const relative = (path) =>
    path.startsWith(`${appHome}/`) ? path.slice(appHome.length + 1) : path;

  function ready() {
    if (prepared === null) {
      prepared = (async () => {
        for (const dir of [dirs.root, dirs.thumbs, dirs.blobs])
          await attempt(exec, [MKDIR, "-p", "-m", "700", dir]);
        await pruneCache(exec, dirs.root, CACHE_LIMITS, now()).catch(() => 0);
      })();
    }
    return prepared;
  }

  async function measure(path) {
    const result = await attempt(exec, sizeArgv(path));
    if (result === null || result.code !== 0) return null;
    return parseSipsSize(result.stdout);
  }

  async function vet(source) {
    if (source.kind === "file") {
      const verdict = await guard.attachable([fileRef({ path: source.path })]);
      if (verdict.allowed.length !== 1)
        return { ok: false, reason: verdict.refused[0]?.reason ?? "refused" };
    }
    const stat = parseStat((await attempt(exec, statArgv(source.path)))?.stdout);
    if (stat === null || !stat.regular) return { ok: false, reason: "missing" };
    if (stat.size > MAX_IMAGE_BYTES) return { ok: false, reason: "large" };
    if (source.kind === "file") {
      const bytes = parseHexBytes((await attempt(exec, sniffArgv(source.path)))?.stdout);
      if (sniffImage(bytes) === null) return { ok: false, reason: "format" };
    }
    return { ok: true, mtime: stat.mtime, size: stat.size };
  }

  async function copy(path, out, dims, edge) {
    if (await succeeded(exec, [TEST, "-s", out])) return true;
    const partial = `${out}.partial.png`;
    if (!(await succeeded(exec, copyArgv(path, partial, dims, edge)))) return false;
    if (await succeeded(exec, [MOVE, "-f", partial, out])) return true;
    await attempt(exec, [REMOVE, "-f", "--", partial]);
    return false;
  }

  function refuse(source, reason) {
    entries.set(source.key, { status: "unavailable", name: source.name, reason });
  }

  async function inspect(source) {
    await ready();
    const checked = await vet(source);
    if (!checked.ok) return refuse(source, checked.reason);
    const dims = await measure(source.path);
    if (dims === null) return refuse(source, "decode");
    let key = baseName(source.path).split(".")[0];
    if (source.kind === "file")
      key = cacheKey({ path: source.path, mtime: checked.mtime, size: checked.size });
    const out = `${dirs.thumbs}/${key}-t.png`;
    if (!(await copy(source.path, out, dims, THUMB_EDGE))) return refuse(source, "decode");
    const entry = {
      status: "ready",
      name: source.name,
      path: source.path,
      key,
      bytes: checked.size,
      source: dims,
      thumb: { url: relative(out), width: dims.width, height: dims.height },
      viewer: null,
    };
    entries.set(source.key, entry);
    stems.set(key, entry);
  }

  function ensure(source) {
    if (source.kind === "wait" || source.kind === "gone" || entries.has(source.key)) return;
    entries.set(source.key, { status: "pending", name: source.name });
    limited(() => inspect(source))
      .catch(() => refuse(source, "decode"))
      .then(() => onChange());
  }

  function indexOf(transcript) {
    if (!indexes.has(transcript)) {
      indexes.set(transcript, freshIndex());
      if (indexes.size > MAX_INDEXES) indexes.delete(indexes.keys().next().value);
    }
    return indexes.get(transcript);
  }

  async function runScan(transcript, index) {
    index.scanning = true;
    index.startedAt = now();
    const startedAt = index.startedAt;
    await ready();
    const result = await attempt(exec, scanArgv(tool, transcript, dirs.blobs, index.offset));
    index.scanning = false;
    const scan = result?.code === 0 ? parseScan(result.stdout, dirs.blobs) : null;
    if (scan !== null) mergeScan(index, scan, startedAt);
    if (scan === null) index.covered = startedAt;
    onChange();
    if (last !== null) sync(last);
  }

  function later(ms) {
    if (scheduled) return;
    scheduled = true;
    timer.after(ms, () => {
      scheduled = false;
      if (last !== null) sync(last);
    });
  }

  function requestScan(transcript) {
    const index = indexOf(transcript);
    if (index.scanning) return;
    const wait = RETRY_MS - (now() - index.startedAt);
    if (wait > 0) {
      later(wait);
      return;
    }
    runScan(transcript, index);
  }

  function planOf(item, ctx) {
    const sig = `${refSignature(item)}|${ctx.cwd}`;
    const known = plans.get(item.id);
    if (known?.sig === sig) return known.refs;
    const refs = itemRefs(item, ctx);
    plans.set(item.id, { sig, refs });
    trimmed(plans);
    return refs;
  }

  function inlineSources(item, refs, index, claimed) {
    if (refs.inline === 0) return { sources: [], wait: false };
    const found = index === null ? null : imagesFor(index, item, claimed);
    if (found !== null)
      return {
        sources: found.map((image, at) => blobSource(image, tileName(item, at))),
        wait: false,
      };
    const pending = index !== null && !settled(index, item);
    const kind = pending ? "wait" : "gone";
    return {
      sources: Array.from({ length: refs.inline }, (_, at) =>
        placeholder(kind, item.id, at, tileName(item, at))
      ),
      wait: pending,
    };
  }

  function toolSources(item, refs, index) {
    if (refs.paths.length > 0 || !wantsScan(item) || index === null)
      return { sources: [], wait: false };
    const found = imagesFor(index, item);
    if (found !== null)
      return {
        sources: found.map((image, at) => blobSource(image, `Image ${at + 1}`)),
        wait: false,
      };
    return { sources: [], wait: !settled(index, item) };
  }

  function resolve(item, refs, index, claimed) {
    const direct = refs.paths.map(fileSource);
    const extra =
      item.type === "tool"
        ? toolSources(item, refs, index)
        : inlineSources(item, refs, index, claimed);
    return { sources: [...extra.sources, ...direct], links: refs.links, waiting: extra.wait };
  }

  function sync(request) {
    last = request;
    if (syncing) return;
    syncing = true;
    try {
      pass(request);
    } finally {
      syncing = false;
    }
  }

  function pass(request) {
    const ctx = { home, cwd: request.cwd };
    const index = request.transcript === null ? null : indexOf(request.transcript);
    const claimed = new Set();
    let unsettled = false;
    for (const item of request.items) {
      if (!wantsMedia(item)) continue;
      const found = resolve(item, planOf(item, ctx), index, claimed);
      shown.set(item.id, found);
      for (const source of found.sources) ensure(source);
      if (found.waiting) unsettled = true;
    }
    trimmed(shown);
    if (unsettled) requestScan(request.transcript);
  }

  function tileOf(id, source, at) {
    const base = {
      id: `${id}:${at}`,
      key: source.key,
      kind: source.kind,
      name: source.name,
      path: source.path,
    };
    if (source.kind === "wait") return { ...base, status: "pending" };
    if (source.kind === "gone") return { ...base, status: "unavailable", reason: "gone" };
    const entry = entries.get(source.key) ?? { status: "pending" };
    return { ...base, ...entry };
  }

  function tilesOf(item) {
    const found = shown.get(item.id);
    if (found === undefined || (found.sources.length === 0 && found.links.length === 0))
      return null;
    return {
      tiles: found.sources.map((source, at) => tileOf(item.id, source, at)),
      links: found.links,
    };
  }

  const infoOf = (key) => entries.get(key) ?? stems.get(key) ?? null;

  async function prepareViewer(key) {
    const entry = infoOf(key);
    if (entry?.status !== "ready" || entry.viewer !== null) return;
    if (Math.max(entry.source.width, entry.source.height) <= THUMB_EDGE) {
      entry.viewer = { state: "ready", url: entry.thumb.url };
      onChange();
      return;
    }
    entry.viewer = { state: "loading" };
    onChange();
    const out = `${dirs.thumbs}/${entry.key}-v.png`;
    const made = await limited(() => copy(entry.path, out, entry.source, VIEW_EDGE)).catch(
      () => false
    );
    entry.viewer = made ? { state: "ready", url: relative(out) } : { state: "failed" };
    onChange();
  }

  return {
    sync,
    tilesOf,
    infoOf,
    prepareViewer,
    reveal: (path) => reveal(exec, path),
    indexOf,
  };
}
