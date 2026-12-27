import { cacheKey } from "../../../bench/gallerymodel.js";
import { makePixelCopy, makeThumbnail, parseSipsSize, sizeArgv } from "../../../bench/media.js";
import { PIXEL_FACTORS } from "../../../bench/zoom.js";
import { isImagePath } from "../../composer.model.js";

export const PREVIEW_BOX = 46;
export const PREVIEW_MAX_BYTES = 50 * 1024 * 1024;
const PREVIEW_CONCURRENCY = 3;

const DEVICE_SCALE = 2;
const DEVICE_BOX = PREVIEW_BOX * DEVICE_SCALE;
const STAT = "/usr/bin/stat";
const TEST = "/bin/test";
const MKDIR = "/bin/mkdir";
const MOVE = "/bin/mv";
const REMOVE = "/bin/rm";
const TOOL_TIMEOUT_MS = 30000;

export function statArgv(path) {
  return [STAT, "-L", "-f", "%z %m %HT", "--", path];
}

export function parseStat(stdout) {
  const found = /^(\d+) (\d+) (.+)$/.exec(String(stdout ?? "").trim());
  if (!found) return null;
  return {
    size: Number(found[1]),
    mtime: Number(found[2]),
    folder: found[3] === "Directory",
    regular: found[3] === "Regular File",
  };
}

export function planPreview(dims) {
  const width = dims?.width;
  const height = dims?.height;
  if (!(width > 0) || !(height > 0)) return null;
  const longest = Math.max(width, height);
  const factor = PIXEL_FACTORS.filter((step) => step * longest <= DEVICE_BOX).pop();
  if (factor !== undefined) {
    return {
      mode: "pixel",
      factor,
      shown: { width: (factor * width) / DEVICE_SCALE, height: (factor * height) / DEVICE_SCALE },
    };
  }
  const scale = Math.min(1, PREVIEW_BOX / longest);
  return {
    mode: "smooth",
    factor: 1,
    shown: {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
    },
  };
}

export async function attempt(exec, argv) {
  try {
    return await exec(argv[0], argv.slice(1), { timeout: TOOL_TIMEOUT_MS });
  } catch {
    return null;
  }
}

export async function succeeded(exec, argv) {
  const result = await attempt(exec, argv);
  return result !== null && result.code === 0;
}

export function gate(limit) {
  let active = 0;
  const waiting = [];
  const release = () => {
    active -= 1;
    const next = waiting.shift();
    if (next !== undefined) next();
  };
  return async (task) => {
    if (active >= limit) await new Promise((resolve) => waiting.push(resolve));
    active += 1;
    try {
      return await task();
    } finally {
      release();
    }
  };
}

export function createPreviews({ exec, dir, home, tools, onChange }) {
  const entries = new Map();
  const running = new Map();
  const limited = gate(PREVIEW_CONCURRENCY);

  const relative = (path) => (path.startsWith(`${home}/`) ? path.slice(home.length + 1) : path);

  async function measure(path) {
    const result = await attempt(exec, sizeArgv(path));
    if (result === null || result.code !== 0) return null;
    return parseSipsSize(result.stdout);
  }

  async function smooth(path, out) {
    const partial = `${out}.partial.png`;
    if ((await makeThumbnail(exec, path, partial, DEVICE_BOX)) === null) return false;
    if (await succeeded(exec, [MOVE, "-f", partial, out])) return true;
    await attempt(exec, [REMOVE, "-f", "--", partial]);
    return false;
  }

  async function render(path, out, plan) {
    if (!(await succeeded(exec, [MKDIR, "-p", dir]))) return false;
    if (
      plan.mode === "pixel" &&
      (await makePixelCopy(exec, path, out, plan.factor, tools)) !== null
    )
      return true;
    return smooth(path, out);
  }

  async function preview(path, key) {
    const dims = await measure(path);
    const plan = planPreview(dims);
    if (plan === null) return null;
    const out = `${dir}/${key}.png`;
    const cached = await succeeded(exec, [TEST, "-s", out]);
    if (!cached && !(await render(path, out, plan))) return null;
    return { url: relative(out), shown: plan.shown };
  }

  async function refresh(path) {
    const result = await attempt(exec, statArgv(path));
    const stat = parseStat(result?.stdout);
    if (stat === null || result.code !== 0) {
      entries.delete(path);
      return;
    }
    const key = cacheKey({ path, mtime: stat.mtime, size: stat.size });
    if (entries.get(path)?.key === key) return;
    entries.set(path, { key, folder: stat.folder, url: null, shown: null });
    onChange();
    if (stat.folder || !isImagePath(path) || stat.size > PREVIEW_MAX_BYTES) return;
    const made = await limited(() => preview(path, key));
    if (made === null || entries.get(path)?.key !== key) return;
    entries.set(path, { key, folder: false, ...made });
    onChange();
  }

  return {
    want(path) {
      if (!path.startsWith("/")) return Promise.resolve();
      if (!running.has(path)) {
        const started = refresh(path)
          .catch(() => null)
          .finally(() => running.delete(path));
        running.set(path, started);
      }
      return running.get(path);
    },
    infoOf(path) {
      return entries.get(path) ?? null;
    },
  };
}
