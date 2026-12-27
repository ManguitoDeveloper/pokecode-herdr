import { musicIn } from "../../../shared/assets/assets.js";
import { classifyLibrary } from "../radio.model.js";
import { thumbnailArgv } from "../../bench/media.js";
import { MKDIR } from "./file.js";

export const FIND = "/usr/bin/find";
const STAT = "/usr/bin/stat";
const MDLS = "/usr/bin/mdls";
const PYTHON = "/usr/bin/python3";
const LS = "/bin/ls";
const RM = "/bin/rm";
const CP = "/bin/cp";
const COVERS_TOOL = "tools/radio/covers.py";
const DEFAULT_STATE_DIR = ".local/state/pokecode/radio";
const DEFAULT_ART_DIR = ".local/state/pokecode/radio-art";
const ART_GENERATIONS = ["1", "2", "3", "4", "5"];
const ART_EXTENSIONS = ["png", "jpg", "jpeg"];
const THUMB_DIR = ".cache/radio/covers";
const CACHE_FILE = "library.json";
export const BATCH = 200;
const THUMB_SIZE = 64;
const EXEC_TIMEOUT_MS = 60_000;
const MDLS_FIELDS = 5;
const CACHE_VERSION = 2;
const TAGS_FILE = "tags.json";
const NULL_TEXT = "(null)";

const MDLS_ARGS = [
  "-raw",
  "-name",
  "kMDItemAlbum",
  "-name",
  "kMDItemAudioTrackNumber",
  "-name",
  "kMDItemDurationSeconds",
  "-name",
  "kMDItemTitle",
  "-name",
  "kMDItemWhereFroms",
];

const text = (value) => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);

function expandHome(path, home) {
  if (path === "~") return home;
  if (path.startsWith("~/")) return `${home}/${path.slice(2)}`;
  return path;
}

const number = (value) => (Number.isFinite(value) ? value : null);

const trimSlash = (path) => (path.length > 1 ? path.replace(/\/+$/, "") : path);

export function radioPaths(config, home, base) {
  const folder = text(config?.folder);
  const stateDir = text(config?.stateDir);
  const artDir = text(config?.artDir);
  return {
    folder: trimSlash(expandHome(folder ?? musicIn(base), home)),
    stateDir: trimSlash(expandHome(stateDir ?? `${home}/${DEFAULT_STATE_DIR}`, home)),
    artDir: trimSlash(expandHome(artDir ?? `${home}/${DEFAULT_ART_DIR}`, home)),
    thumbDir: `${base}/${THUMB_DIR}`,
  };
}

const artName = (generation) => `art-gen${generation}`;

export function artArgv(artDir) {
  const names = ART_GENERATIONS.flatMap((generation) =>
    ART_EXTENSIONS.map((extension) => `${artDir}/gen${generation}.${extension}`)
  );
  return [STAT, "-f", "%m\t%z\t%N", ...names];
}

export function parseArt(stdout, artDir) {
  const found = new Map();
  const pattern = new RegExp(`^gen([1-5])\\.(${ART_EXTENSIONS.join("|")})$`);
  for (const line of String(stdout ?? "").split("\n")) {
    const parts = line.split("\t");
    if (parts.length < 3) continue;
    const path = parts.slice(2).join("\t");
    const match = path.startsWith(`${artDir}/`)
      ? pattern.exec(path.slice(artDir.length + 1))
      : null;
    if (match === null || found.has(match[1])) continue;
    found.set(match[1], { path, extension: match[2], stamp: `${path}\0${parts[0]}\0${parts[1]}` });
  }
  return found;
}

export function artCopyArgv(file, target) {
  if (file.extension === "png") return [CP, "-f", file.path, target];
  return thumbnailArgv(file.path, target, THUMB_SIZE);
}

export function withArt(albums, generations) {
  return albums.map((album) => {
    if (album.cover !== null || !generations.has(album.generation)) return album;
    return { ...album, cover: artName(album.generation) };
  });
}

const globLiteral = (path) => path.replace(/[\\*?[]/g, "\\$&");

export function findArgv(folder) {
  return [
    FIND,
    folder,
    "-maxdepth",
    "3",
    "-type",
    "f",
    "-iname",
    "*.mp3",
    "-not",
    "-path",
    `${globLiteral(folder)}/.*`,
    "-not",
    "-path",
    `${globLiteral(folder)}/*/.*`,
    "-exec",
    STAT,
    "-f",
    "%m\t%z\t%N",
    "{}",
    "+",
  ];
}

export function parseFind(stdout, folder) {
  const prefix = `${folder}/`;
  const files = [];
  let tail = false;
  for (const line of String(stdout ?? "").split("\n")) {
    const parts = line.split("\t");
    if (parts.length < 3) {
      if (tail && line !== "") files.pop();
      tail = false;
      continue;
    }
    tail = false;
    const path = parts.slice(2).join("\t");
    const mtime = Number(parts[0]);
    const size = Number(parts[1]);
    if (!path.startsWith(prefix) || !/\.mp3$/i.test(path) || path.includes("/../")) continue;
    if (!Number.isFinite(mtime) || !Number.isFinite(size)) continue;
    files.push({ path, rel: path.slice(prefix.length), mtime, size });
    tail = true;
  }
  return files;
}

export function mdlsArgv(paths) {
  return [MDLS, ...MDLS_ARGS, ...paths];
}

function firstUrl(value) {
  const match = /"((?:[^"\\]|\\.)*)"/.exec(value);
  if (match === null) return null;
  try {
    return JSON.parse(`"${match[1]}"`);
  } catch {
    return match[1];
  }
}

function mdlsEntry(parts) {
  const clean = parts.map((part) => (part === NULL_TEXT ? null : text(part)));
  const track = Number.parseInt(clean[1] ?? "", 10);
  const duration = Number.parseFloat(clean[2] ?? "");
  return {
    album: clean[0],
    track: Number.isFinite(track) ? track : null,
    duration: Number.isFinite(duration) ? duration : null,
    title: clean[3],
    from: clean[4] === null ? null : firstUrl(clean[4]),
  };
}

export function parseMdls(stdout, count) {
  const parts = String(stdout ?? "").split("\0");
  const tags = [];
  for (let at = 0; at < count; at++) {
    const slice = parts.slice(at * MDLS_FIELDS, (at + 1) * MDLS_FIELDS);
    if (slice.length < MDLS_FIELDS) {
      tags.push(null);
      continue;
    }
    tags.push(mdlsEntry(slice));
  }
  return tags;
}

function bundledEntry(saved) {
  const track = number(saved?.track);
  return {
    album: text(saved?.album),
    track: track === null ? null : Math.trunc(track),
    duration: number(saved?.duration),
    title: text(saved?.title),
    from: Array.isArray(saved?.froms) ? text(saved.froms[0]) : null,
  };
}

export function parseTagsFile(raw) {
  try {
    const parsed = JSON.parse(String(raw ?? ""));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return new Map();
    return new Map(Object.entries(parsed).map(([rel, saved]) => [rel, bundledEntry(saved)]));
  } catch {
    return new Map();
  }
}

export function coversArgv(base, paths) {
  return [PYTHON, "-I", "-B", `${base}/${COVERS_TOOL}`, "hash", ...paths];
}

function extractArgv(base, path, outBase) {
  return [PYTHON, "-I", "-B", `${base}/${COVERS_TOOL}`, "extract", path, outBase];
}

export function parseCovers(stdout) {
  try {
    const parsed = JSON.parse(String(stdout ?? ""));
    const result = new Map();
    for (const [path, hash] of Object.entries(parsed))
      result.set(path, typeof hash === "string" && hash !== "" ? hash : null);
    return result;
  } catch {
    return new Map();
  }
}

const COPY_SUFFIX = /\s\(\d+\)(?=\.mp3$)/i;

function claimedBy(kept, entry) {
  const album = text(entry.album);
  const copyKey = `copy\0${entry.rel.replace(COPY_SUFFIX, "")}`;
  if (kept.has(copyKey)) return true;
  if (album === null || entry.track === null || entry.duration === null) return false;
  const trackKey = `track\0${album}\0${entry.track}`;
  const sameTrack = kept.get(trackKey) ?? [];
  return sameTrack.some((duration) => Math.abs(duration - entry.duration) <= 1);
}

function claim(kept, entry) {
  kept.set(`copy\0${entry.rel.replace(COPY_SUFFIX, "")}`, []);
  const album = text(entry.album);
  if (album === null || entry.track === null || entry.duration === null) return;
  const trackKey = `track\0${album}\0${entry.track}`;
  kept.set(trackKey, [...(kept.get(trackKey) ?? []), entry.duration]);
}

export function dedupe(entries) {
  const oldest = [...entries].sort(
    (left, right) => left.mtime - right.mtime || (left.rel < right.rel ? -1 : 1)
  );
  const kept = new Map();
  const result = [];
  for (const entry of oldest) {
    if (claimedBy(kept, entry)) continue;
    claim(kept, entry);
    result.push(entry);
  }
  return result.sort((left, right) => (left.rel < right.rel ? -1 : 1));
}

function chunks(list) {
  const groups = [];
  for (let at = 0; at < list.length; at += BATCH) groups.push(list.slice(at, at + BATCH));
  return groups;
}

export function parseCache(raw) {
  try {
    const parsed = JSON.parse(String(raw ?? ""));
    if (parsed?.v !== CACHE_VERSION || typeof parsed.files !== "object" || parsed.files === null)
      return {};
    return parsed.files;
  } catch {
    return {};
  }
}

const safeRel = (rel) => !rel.startsWith("/") && !rel.split("/").includes("..");

export function cacheEntries(files, folder) {
  return Object.entries(files)
    .filter(([rel, saved]) => typeof saved === "object" && saved !== null && safeRel(rel))
    .map(([rel, saved]) => ({
      path: `${folder}/${rel}`,
      rel,
      mtime: number(saved.mtime) ?? 0,
      size: number(saved.size) ?? 0,
      album: text(saved.album),
      title: text(saved.title),
      track: number(saved.track),
      duration: number(saved.duration),
      from: text(saved.from),
      cover: text(saved.cover),
    }));
}

const blankTags = () => ({
  album: null,
  title: null,
  track: null,
  duration: null,
  from: null,
  cover: null,
});

const EMPTY_VIEW = Object.freeze({
  entries: [],
  songs: [],
  albums: [],
  count: 0,
  untagged: 0,
  scanning: false,
});

export function createRadioLibrary({
  exec,
  readTextFile,
  writeTextFile,
  spawn,
  paths,
  base,
  map,
  overrides,
  subscribe,
}) {
  const { folder, stateDir, thumbDir, artDir } = paths;
  const cachePath = `${stateDir}/${CACHE_FILE}`;
  let started = false;
  let queue = Promise.resolve();
  let snapshot = { state: "idle", ...EMPTY_VIEW };
  let cacheText = null;
  let cacheLoaded = false;
  let cache = {};
  let thumbs = new Set();
  const artSeen = new Map();
  const listeners = new Set(subscribe === undefined ? [] : [subscribe]);

  const run = async (argv) => {
    try {
      return await exec(argv[0], argv.slice(1), { timeout: EXEC_TIMEOUT_MS });
    } catch {
      return { code: 1, stdout: "", stderr: "" };
    }
  };

  const publish = (next) => {
    snapshot = next;
    for (const listener of listeners) listener(snapshot);
  };

  const loadCache = async () => {
    if (cacheLoaded) return;
    cacheLoaded = true;
    await run([MKDIR, "-m", "700", "-p", stateDir]);
    try {
      cacheText = await readTextFile(cachePath);
    } catch {
      cacheText = null;
    }
    cache = parseCache(cacheText);
  };

  const saveCache = async (files) => {
    const next = `${JSON.stringify({ v: CACHE_VERSION, files })}\n`;
    if (next === cacheText) return;
    try {
      await writeTextFile(cachePath, next, cacheText);
      cacheText = next;
    } catch {
      cacheText = null;
      try {
        cacheText = await readTextFile(cachePath);
        await writeTextFile(cachePath, next, cacheText);
        cacheText = next;
      } catch {
        cacheText = null;
      }
    }
  };

  const readBundled = async () => {
    try {
      return parseTagsFile(await readTextFile(`${folder}/${TAGS_FILE}`));
    } catch {
      return new Map();
    }
  };

  const readTags = async (allPairs) => {
    const bundled = await readBundled();
    for (const [file, entry] of allPairs) Object.assign(entry, bundled.get(file.rel));
    const pairs = allPairs.filter(([file]) => !bundled.has(file.rel));
    for (const group of chunks(pairs)) {
      const result = await run(mdlsArgv(group.map(([file]) => file.path)));
      const tags = parseMdls(result.stdout, group.length);
      group.forEach(([, entry], index) => {
        if (tags[index] !== null) Object.assign(entry, tags[index]);
      });
    }
  };

  const readCovers = async (pairs) => {
    for (const group of chunks(pairs)) {
      const result = await run(
        coversArgv(
          base,
          group.map(([file]) => file.path)
        )
      );
      if (result.code !== 0) continue;
      const found = parseCovers(result.stdout);
      for (const [file, entry] of group) entry.cover = found.get(file.path) ?? null;
    }
  };

  const listThumbs = async () => {
    const result = await run([LS, "-1", thumbDir]);
    if (result.code !== 0) return new Set();
    return new Set(
      String(result.stdout)
        .split("\n")
        .filter((name) => name.endsWith(".png"))
        .map((name) => name.slice(0, -4))
    );
  };

  const makeThumb = async (hash, source) => {
    const target = `${thumbDir}/${hash}.png`;
    const temp = `${stateDir}/cover-${hash}`;
    const extracted = await run(extractArgv(base, source, temp));
    if (extracted.code !== 0) return false;
    const written = String(extracted.stdout).trim();
    const made = await run(thumbnailArgv(written, target, THUMB_SIZE));
    await run([RM, "-f", written]);
    return made.code === 0;
  };

  const ensureThumbs = async (entries) => {
    const firsts = new Map();
    for (const entry of entries)
      if (entry.cover !== null && !firsts.has(entry.cover)) firsts.set(entry.cover, entry.path);
    if (firsts.size === 0) return false;
    await run([MKDIR, "-p", thumbDir]);
    let made = false;
    for (const [hash, source] of firsts) {
      if (thumbs.has(hash)) continue;
      if (await makeThumb(hash, source)) {
        thumbs.add(hash);
        made = true;
      }
    }
    return made;
  };

  const syncArt = async () => {
    const listed = await run(artArgv(artDir));
    const art = parseArt(listed.stdout, artDir);
    const usable = new Set();
    if (art.size === 0) return usable;
    await run([MKDIR, "-p", thumbDir]);
    for (const [generation, file] of art) {
      const name = artName(generation);
      const unchanged = artSeen.get(generation) === file.stamp && thumbs.has(name);
      if (!unchanged) {
        const copied = await run(artCopyArgv(file, `${thumbDir}/${name}.png`));
        if (copied.code !== 0) continue;
        artSeen.set(generation, file.stamp);
        thumbs.add(name);
      }
      usable.add(generation);
    }
    return usable;
  };

  const show = (entries, generations) => {
    const kept = dedupe(entries);
    const library = classifyLibrary(kept, map, overrides);
    publish({
      state: kept.length > 0 ? "ready" : "empty",
      entries: kept,
      songs: library.songs,
      albums: withArt(library.albums, generations),
      count: kept.length,
      untagged: kept.filter((entry) => entry.album === null).length,
      scanning: false,
    });
  };

  const finishThumbs = async () => {
    if (await ensureThumbs(snapshot.entries)) publish({ ...snapshot });
  };

  const scanOnce = async () => {
    await loadCache();
    publish({
      ...snapshot,
      state: snapshot.state === "idle" ? "reading" : snapshot.state,
      scanning: true,
    });
    const found = await run(findArgv(folder));
    if (found.code !== 0 && String(found.stdout).trim() === "") {
      publish({ ...EMPTY_VIEW, state: "missing" });
      return;
    }
    const pairs = parseFind(found.stdout, folder)
      .filter((file) => file.size > 0)
      .map((file) => [file, blankTags()]);
    await readTags(pairs);
    await readCovers(pairs);
    const files = Object.fromEntries(
      pairs.map(([file, entry]) => [file.rel, { mtime: file.mtime, size: file.size, ...entry }])
    );
    await saveCache(files);
    cache = files;
    thumbs = await listThumbs();
    show(cacheEntries(files, folder), await syncArt());
    await finishThumbs();
  };

  const loadOnce = async () => {
    await loadCache();
    const entries = cacheEntries(cache, folder);
    if (entries.length === 0) {
      await scanOnce();
      return;
    }
    thumbs = await listThumbs();
    show(entries, new Set(ART_GENERATIONS.filter((generation) => thumbs.has(artName(generation)))));
    await finishThumbs();
  };

  const enqueue = (job) => {
    const next = queue.then(job, job);
    queue = next.catch(() => null);
    return next;
  };

  const start = () => {
    if (started) return;
    started = true;
    spawn(() => enqueue(loadOnce).catch(() => null));
  };

  const refresh = () =>
    enqueue(async () => {
      try {
        await scanOnce();
      } finally {
        if (snapshot.scanning) publish({ ...snapshot, scanning: false });
      }
    });

  const on = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  return {
    start,
    refresh,
    on,
    snapshot: () => snapshot,
    thumbPath: (hash) => (thumbs.has(hash) ? `${thumbDir}/${hash}.png` : null),
  };
}
