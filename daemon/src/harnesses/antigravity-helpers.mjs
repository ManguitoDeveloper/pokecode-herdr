import { open, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { insideOf } from "../inside.mjs";
import { LIMITS } from "../protocol.mjs";
import { textOf } from "./antigravity-lines.mjs";

const TRANSCRIPT_PATH = [".system_generated", "logs", "transcript_full.jsonl"];
const TAIL_SIZES = [65536, LIMITS.LINE_BYTES + 1];
const MAX_CHECKED = 32;

export function helperTranscripts({ brain, accepts }) {
  return async function locate(helper) {
    const real = await realpath(join(brain, helper, ...TRANSCRIPT_PATH)).catch(() => null);
    const inside = real === null ? null : await insideOf(real, brain);
    if (inside === null || !accepts(real, inside)) return null;
    const info = await stat(real).catch(() => null);
    return info?.isFile() ? { real, size: info.size, mtimeMs: info.mtimeMs } : null;
  };
}

async function readTail({ real, size }, bytes) {
  const handle = await open(real, "r");
  try {
    const start = Math.max(0, size - bytes);
    const buffer = Buffer.allocUnsafe(size - start);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
    return { text: buffer.toString("utf8", 0, bytesRead), whole: start === 0 };
  } finally {
    await handle.close();
  }
}

function lastLineOf({ text, whole }) {
  const end = text.lastIndexOf("\n");
  if (end === -1) return null;
  const start = text.lastIndexOf("\n", end - 1) + 1;
  return start === 0 && !whole ? null : text.slice(start, end);
}

async function lastLine(file) {
  for (const bytes of TAIL_SIZES) {
    const line = lastLineOf(await readTail(file, bytes));
    if (line !== null) return JSON.parse(line);
  }
  return null;
}

function finalAnswer(line, stopState) {
  return stopState(line, null) === true ? textOf(line.content) : null;
}

export function withHelperEnds(normalizer, { locate, stopState }) {
  const seen = new Map();

  async function check({ id, helper, reported }) {
    const file = await locate(helper);
    if (file === null) return reported ? normalizer.endHelper(id) : [];
    const signature = `${file.size}:${file.mtimeMs}`;
    if (seen.get(id) === signature) return [];
    const line = await lastLine(file).catch(() => undefined);
    if (line === undefined) return [];
    seen.set(id, signature);
    const final = finalAnswer(line, stopState);
    return final === null ? [] : normalizer.endHelper(id, final);
  }

  async function settle() {
    const events = [];
    for (const card of normalizer.openHelpers().slice(-MAX_CHECKED))
      events.push(...(await check(card)));
    return events;
  }

  return { ...normalizer, settle };
}
