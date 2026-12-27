import { createHash } from "crypto";
import { LEVELS, assetFactor, nearestLevel } from "../utils/camera.js";

export const PYTHON = "/usr/bin/python3";
export const TOOL = "tools/field/levels.py";
const CACHE_DIR = ".cache/levels";
const CHUNK = 1024;
const MAX_MB = 300;
const RING = 1;
const KEY_LENGTH = 12;
const JOB_TIMEOUT_MS = 120_000;
const STAT_TIMEOUT_MS = 3_000;
const BLUR_ORDER = [1, 0.75, 0.5, 1.5, 2, 3];
const SCALE_FACTORS = [2, 3];
const STAT_SLOTS = 4;

const text = (value) => (typeof value === "string" && value !== "" ? value : undefined);
const count = (value) => (Number.isFinite(value) && value > 0 ? value : undefined);

export function levelOptions(zoom) {
  return {
    tool: text(zoom?.tool),
    cacheDir: text(zoom?.cacheDir),
    chunk: count(zoom?.chunk),
    maxMb: count(zoom?.cacheMaxMB),
  };
}

export function halfPath(rel) {
  return rel.replace(/(\.\w+)$/, "@half$1");
}

export function cacheKey(rels, stats) {
  const hash = createHash("sha1");
  rels.forEach((rel, at) => hash.update(`${rel}\n${stats[at].size}\n${stats[at].mtime}\n`));
  return String(hash.digest("hex")).slice(0, KEY_LENGTH);
}

export function statWith(exec) {
  return async (path) => {
    try {
      const result = await exec("/usr/bin/stat", ["-f", "%z %m", "--", path], {
        timeout: STAT_TIMEOUT_MS,
      });
      const match = /^(\d+) (\d+)$/m.exec(String(result?.stdout ?? ""));
      if (result.code !== 0 || !match) return null;
      return { size: Number(match[1]), mtime: Number(match[2]) };
    } catch {
      return null;
    }
  };
}

export function visibleChunks(index, factor, view, ring = RING) {
  const { w, h, chunk, cols, rows } = index;
  const size = chunk / factor;
  const first = (start) => Math.floor(start / size) - ring;
  const last = (end) => Math.ceil(end / size) - 1 + ring;
  const out = [];
  for (let r = Math.max(0, first(view.y)); r <= Math.min(rows - 1, last(view.y + view.h)); r += 1) {
    for (
      let c = Math.max(0, first(view.x));
      c <= Math.min(cols - 1, last(view.x + view.w));
      c += 1
    ) {
      out.push({
        c,
        r,
        x: c * size,
        y: r * size,
        w: Math.min(chunk, w - c * chunk) / factor,
        h: Math.min(chunk, h - r * chunk) / factor,
      });
    }
  }
  return out;
}

export function bounded(task, slots) {
  let active = 0;
  const waiting = [];

  function pump() {
    if (active >= slots || waiting.length === 0) return;
    const { args, resolve, reject } = waiting.shift();
    active += 1;
    new Promise((done) => done(task(...args))).then(resolve, reject).finally(() => {
      active -= 1;
      pump();
    });
  }

  return (...args) =>
    new Promise((resolve, reject) => {
      waiting.push({ args, resolve, reject });
      pump();
    });
}

export function createQueue() {
  const urgent = [];
  const later = [];
  let current = null;
  let draining = null;

  const take = () => urgent.shift() ?? later.shift();

  async function loop() {
    for (let job = take(); job; job = take()) {
      current = job.id;
      await job.run().catch(() => false);
      current = null;
    }
  }

  function kick() {
    if (draining) return;
    draining = loop().finally(() => {
      draining = null;
      if (urgent.length + later.length > 0) kick();
    });
  }

  return {
    push(job, front = false) {
      const same = (waiting) => waiting.id === job.id;
      const at = later.findIndex(same);
      if (current === job.id || urgent.some(same)) return false;
      if (at !== -1 && !front) return false;
      if (at !== -1) later.splice(at, 1);
      if (front) urgent.push(job);
      if (!front) later.push(job);
      kick();
      return true;
    },
    idle: () => draining ?? Promise.resolve(),
    size: () => urgent.length + later.length + (current === null ? 0 : 1),
  };
}

/** @param {{ onReady?: (...args: any[]) => any, [key: string]: any }} options */
export function createLevels({
  base,
  exec,
  stat,
  exists,
  readText,
  python = PYTHON,
  tool = TOOL,
  cacheDir = CACHE_DIR,
  chunk = CHUNK,
  maxMb = MAX_MB,
  onReady = () => {},
}) {
  const queue = createQueue();
  const statSlot = bounded(stat, STAT_SLOTS);
  const artifacts = new Map();
  const stats = new Map();
  const halves = new Map();
  const absolute = (rel) => `${base}/${rel}`;

  const statOf = (rel) => {
    if (!stats.has(rel)) stats.set(rel, statSlot(absolute(rel)));
    return stats.get(rel);
  };

  const run = async (args) => {
    const result = await exec(python, ["-B", absolute(tool), ...args], {
      cwd: base,
      timeout: JOB_TIMEOUT_MS,
    });
    return result.code === 0;
  };

  async function loadIndex(file) {
    try {
      const index = JSON.parse(await readText(absolute(file)));
      const valid = [index.w, index.h, index.chunk, index.cols, index.rows].every(
        (value) => Number.isFinite(value) && value > 0
      );
      if (!valid) return null;
      return index;
    } catch {
      return null;
    }
  }

  async function settle(spec, entry, probe) {
    if (spec.kind === "scale") entry.index = await loadIndex(probe);
    if (spec.kind === "scale" && entry.index === null) {
      entry.status = "failed";
      return;
    }
    entry.status = "ready";
    onReady(spec.rels[0]);
  }

  async function build(spec, entry, probe) {
    entry.status = "building";
    const built = await run(spec.args(entry.key)).catch(() => false);
    if (built && (await exists(absolute(probe)))) {
      await settle(spec, entry, probe);
      return;
    }
    entry.status = "failed";
  }

  async function resolve(spec, entry) {
    const found = await Promise.all(spec.rels.map(statOf));
    if (found.some((one) => one === null)) {
      entry.status = "failed";
      return;
    }
    entry.key = cacheKey(spec.rels, found);
    entry.probe = spec.probe(entry.key);
    if (await exists(absolute(entry.probe))) {
      await settle(spec, entry, entry.probe);
      return;
    }
    entry.status = "queued";
    queue.push({ id: spec.id, run: () => build(spec, entry, entry.probe) }, entry.front);
  }

  function want(id, make, front) {
    const known = artifacts.get(id);
    if (known) {
      known.front = known.front || front;
      if (front && known.status === "queued")
        queue.push({ id, run: () => build(known.spec, known, known.probe) }, true);
      return known;
    }
    const spec = make();
    const entry = {
      status: "resolving",
      key: null,
      probe: null,
      index: null,
      resolved: null,
      front,
      spec,
    };
    artifacts.set(id, entry);
    entry.resolved = resolve(spec, entry).catch(() => {
      entry.status = "failed";
    });
    return entry;
  }

  const dirOf = (key, kind, level) => `${cacheDir}/${key}/${kind}@${level}`;
  const nameOf = (rel) => rel.slice(rel.lastIndexOf("/") + 1);

  const scaleId = (rel, factor) => `scale:${factor}:${rel}`;
  const spriteId = (rel, factor) => `sprite:${factor}:${rel}`;
  const blurId = (map, level, over) => `blur:${level}:${map}:${over ?? ""}`;

  const scaleSpec = (rel, factor) => ({
    id: scaleId(rel, factor),
    kind: "scale",
    rels: [rel],
    probe: (key) => `${dirOf(key, "scale", factor)}/index.json`,
    args: (key) => [
      "scale",
      "--src",
      rel,
      "--factor",
      String(factor),
      "--out",
      absolute(dirOf(key, "scale", factor)),
      "--chunk",
      String(chunk),
    ],
  });

  const spriteSpec = (rel, factor) => ({
    id: spriteId(rel, factor),
    kind: "sprite",
    rels: [rel],
    probe: (key) => `${dirOf(key, "sprite", factor)}/${nameOf(rel)}`,
    args: (key) => [
      "sprite",
      "--src",
      rel,
      "--factor",
      String(factor),
      "--out",
      absolute(`${dirOf(key, "sprite", factor)}/${nameOf(rel)}`),
    ],
  });

  const blurSpec = (map, level, over) => ({
    id: blurId(map, level, over),
    kind: "blur",
    rels: over === null ? [map] : [map, over],
    probe: (key) => `${dirOf(key, "blur", level)}/blur.png`,
    args: (key) => {
      const overArgs = over === null ? [] : ["--over", over];
      return [
        "blur",
        "--src",
        map,
        ...overArgs,
        "--level",
        String(level),
        "--out",
        absolute(`${dirOf(key, "blur", level)}/blur.png`),
      ];
    },
  });

  function halfOrOriginal(rel) {
    const half = halfPath(rel);
    if (!halves.has(half)) {
      halves.set(half, false);
      exists(absolute(half))
        .catch(() => false)
        .then((found) => {
          halves.set(half, found);
          if (found) onReady(rel);
        });
    }
    if (halves.get(half)) return half;
    return rel;
  }

  const single = (path) => [{ path, x: 0, y: 0, w: null, h: null }];

  function levelImage(rel, z) {
    const factor = assetFactor(z);
    if (factor === "full") return rel;
    if (factor === "half") return halfOrOriginal(rel);
    const entry = want(spriteId(rel, factor), () => spriteSpec(rel, factor), true);
    if (entry.status !== "ready") return rel;
    return `${dirOf(entry.key, "sprite", factor)}/${nameOf(rel)}`;
  }

  function levelMap(rel, z, view = null) {
    const factor = assetFactor(z);
    if (factor === "full") return single(rel);
    if (factor === "half") return single(halfOrOriginal(rel));
    const entry = want(scaleId(rel, factor), () => scaleSpec(rel, factor), true);
    if (entry.status !== "ready") return single(rel);
    const region = view ?? { x: 0, y: 0, w: entry.index.w / factor, h: entry.index.h / factor };
    const dir = dirOf(entry.key, "scale", factor);
    return visibleChunks(entry.index, factor, region).map(({ c, r, x, y, w, h }) => ({
      path: `${dir}/${c}-${r}.png`,
      x,
      y,
      w,
      h,
    }));
  }

  function levelBlur(map, z, over = null) {
    const level = nearestLevel(z);
    const entry = want(blurId(map, level, over), () => blurSpec(map, level, over), true);
    if (entry.status !== "ready") return null;
    return `${dirOf(entry.key, "blur", level)}/blur.png`;
  }

  async function prewarm(map, over = null, { blur = true } = {}) {
    const targets = over === null ? [map] : [map, over];
    const blurLevels = blur ? BLUR_ORDER.filter((level) => LEVELS.includes(level)) : [];
    const specs = [
      ...targets.flatMap((rel) => SCALE_FACTORS.map((factor) => scaleSpec(rel, factor))),
      ...blurLevels.map((level) => blurSpec(map, level, over)),
    ];
    for (const spec of specs) await want(spec.id, () => spec, false).resolved;
  }

  function prune() {
    const args = ["prune", "--dir", absolute(cacheDir), "--max-mb", String(maxMb)];
    queue.push({ id: "prune", run: () => run(args) }, true);
  }

  return { levelImage, levelMap, levelBlur, prewarm, prune, idle: queue.idle, pending: queue.size };
}
