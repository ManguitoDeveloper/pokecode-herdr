import { readTextFile } from "herdr";
import { writeFile } from "fs/promises";
import { exec as hostExec } from "../../shared/lib/io/commands.js";
import { sha256Hex } from "../../shared/utils/sha256.js";
import { parseColor } from "./theme.js";
import { cacheRoot, ensureCache, toolsRoot, runArgv } from "./viewerkit.js";

/** @public */
export const MERMAID_VERSION = "11.17.2";
const RENDER_REV = 2;
const BATCH_SIZE = 12;

const PYTHON = "/usr/bin/python3";
const REMOVE = "/bin/rm";
const TEST = "/bin/test";
const CHROME_PATHS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "~/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];
const EXEC_TIMEOUT_MS = 70000;
const MAX_SOURCE = 50000;
const DARK_LUMINANCE = 0.5;
const OFFSETS = [0x811c9dc5, 0xcbf29ce4];
const PRIME = 0x01000193;
const PAPER_THEME = /^paper:(#[0-9a-f]{6}):(#[0-9a-f]{6}):(#[0-9a-f]{6})$/;
const TRANSIENT = new Set(["busy", "timeout", "library", "no-chrome", "render"]);
const UNAVAILABLE = new Set(["library", "no-chrome"]);

export function diagramTheme(tokens) {
  const color = parseColor(tokens.readingT1);
  if (color === null) return "default";
  const luminance = (0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b) / 255;
  if (luminance > DARK_LUMINANCE) return "dark";
  return "default";
}

/**
 * @public
 * @param {string} theme
 */
export function themeJob(theme) {
  const found = PAPER_THEME.exec(theme);
  if (found === null) return { theme };
  return { theme: "paper", vars: { ink: found[1], fill: found[2], line: found[3] } };
}

function fnv(text, offset) {
  let hash = offset;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), PRIME) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** @public */
export function mermaidKey(source, theme) {
  const text = [RENDER_REV, MERMAID_VERSION, theme, source].join("\0");
  return OFFSETS.map((offset) => fnv(text, offset)).join("");
}

function libraryDir() {
  return `${toolsRoot()}/mermaid`;
}

function chunk(items, size) {
  const groups = [];
  for (let index = 0; index < items.length; index += size)
    groups.push(items.slice(index, index + size));
  return groups;
}

function parseResult(text) {
  try {
    const value = JSON.parse(text);
    if (value !== null && typeof value === "object") return value;
  } catch {
    return null;
  }
  return null;
}

function toResult(json, path) {
  if (typeof json.w === "number" && typeof json.h === "number")
    return { status: "ready", w: json.w, h: json.h, path };
  const error = String(json.error ?? "render");
  if (UNAVAILABLE.has(error)) return { status: "unavailable", reason: error };
  return { status: "error", error };
}

export class MermaidRenderer {
  constructor({ exec = hostExec, readText = readTextFile, writeText = writeFile } = {}) {
    this.exec = exec;
    this.readText = readText;
    this.writeText = writeText;
    this.tail = Promise.resolve();
    this.jobs = 0;
    this.timedOut = new Set();
  }

  async hasPicture(path) {
    const run = await runArgv(this.exec, [TEST, "-f", path]);
    return run !== null && run.code === 0;
  }

  async read(item, theme) {
    const dir = `${cacheRoot()}/mermaid`;
    const text = await this.readText(`${dir}/${item.key}.json`);
    if (text === null) return null;
    const json = parseResult(text);
    if (json === null || json.hash !== sha256Hex(theme + item.source)) return null;
    const path = `${dir}/${item.key}.png`;
    const result = toResult(json, path);
    if (result.status === "ready" && !(await this.hasPicture(path))) return null;
    return { json, result };
  }

  async cached(item, theme) {
    const found = await this.read(item, theme);
    if (found === null || TRANSIENT.has(found.json.error)) return null;
    return found.result;
  }

  async fresh(item, theme) {
    const found = await this.read(item, theme);
    if (found === null)
      return { json: { error: "render" }, result: { status: "error", error: "render" } };
    return found;
  }

  async runBatch(batch, theme, retried) {
    const dir = await ensureCache(this.exec, "mermaid");
    const failed = batch.map((item) => [item.key, { status: "error", error: "render" }]);
    if (dir === null) return failed;
    this.jobs += 1;
    const file = `${dir}/job-${Date.now().toString(36)}-${this.jobs}.json`;
    try {
      await this.writeText(file, JSON.stringify({ ...themeJob(theme), items: batch }));
    } catch {
      return failed;
    }
    const argv = [PYTHON, "-B", `${libraryDir()}/render.py`, "--job", file, "--out", dir];
    argv.push("--lib", `${libraryDir()}/mermaid.min.js`, "--chrome", CHROME_PATHS.join(","));
    const run = await runArgv(this.exec, argv, { timeout: EXEC_TIMEOUT_MS });
    await runArgv(this.exec, [REMOVE, "-f", file]);
    if (run === null || (run.code !== 0 && run.code !== 3)) return failed;
    return this.collect(batch, theme, retried);
  }

  async collect(batch, theme, retried) {
    const results = [];
    const busy = [];
    for (const item of batch) {
      const { json, result } = await this.fresh(item, theme);
      if (json.error === "timeout") this.timedOut.add(item.key);
      if (json.error === "busy" && !retried) busy.push(item);
      if (json.error !== "busy" || retried) results.push([item.key, result]);
    }
    if (busy.length === 0) return results;
    return [...results, ...(await this.runBatch(busy, theme, true))];
  }

  enqueue(task, live) {
    const next = this.tail.then(() => {
      if (live()) return task();
      return undefined;
    });
    this.tail = next.catch(() => undefined);
    return this.tail;
  }

  settled(item) {
    if (item.source.length > MAX_SOURCE) return { status: "error", error: "Diagram too large" };
    if (this.timedOut.has(item.key)) return { status: "error", error: "timeout" };
    return null;
  }

  async partition(items, theme) {
    const hits = [];
    const todo = [];
    for (const item of items) {
      const cached = this.settled(item) ?? (await this.cached(item, theme));
      if (cached !== null) hits.push([item.key, cached]);
      if (cached === null) todo.push(item);
    }
    return { hits, todo };
  }

  async step(batch, theme, onResults) {
    const { hits, todo } = await this.partition(batch, theme);
    if (hits.length > 0) onResults(hits);
    if (todo.length > 0) onResults(await this.runBatch(todo, theme, false));
  }

  async draw({ items, theme, live, onResults }) {
    const { hits, todo } = await this.partition(items, theme);
    if (hits.length > 0) onResults(hits);
    const runs = chunk(todo, BATCH_SIZE).map((batch) =>
      this.enqueue(() => this.step(batch, theme, onResults), live)
    );
    await Promise.all(runs);
  }
}
