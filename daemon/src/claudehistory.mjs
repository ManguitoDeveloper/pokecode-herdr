import { open } from "node:fs/promises";

export const CLAUDE_HISTORY_READ_MAX = 4 * 1024 * 1024;
const CLAUDE_PROMPT_TEXT_MAX = 20000;
const PLACEHOLDER = /\[Pasted text #(\d+)(?: \+\d+ lines)?\]/g;

function expand(display, pasted) {
  if (typeof pasted !== "object" || pasted === null) return display;
  const text = display.replace(PLACEHOLDER, (whole, id) => {
    const content = pasted[id]?.content;
    return typeof content === "string" ? content : whole;
  });
  return text.length <= CLAUDE_PROMPT_TEXT_MAX ? text : display;
}

function readRow(line, cwd) {
  try {
    const row = JSON.parse(line);
    if (row?.project !== cwd || typeof row.display !== "string") return null;
    if (typeof row.timestamp !== "number" || row.display.trim() === "") return null;
    const text = expand(row.display, row.pastedContents);
    if (text.length > CLAUDE_PROMPT_TEXT_MAX) return null;
    return { text, at: row.timestamp };
  } catch {
    return null;
  }
}

async function readTail(file) {
  let handle;
  try {
    handle = await open(file, "r");
  } catch {
    return "";
  }
  try {
    const { size } = await handle.stat();
    const length = Math.min(size, CLAUDE_HISTORY_READ_MAX);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, size - length);
    const raw = buffer.toString("utf8");
    if (size <= length) return raw;
    return raw.slice(raw.indexOf("\n") + 1);
  } catch {
    return "";
  } finally {
    await handle.close();
  }
}

export async function readClaudePrompts(file, cwd) {
  const raw = await readTail(file);
  const rows = [];
  for (const line of raw.split("\n")) {
    if (line === "") continue;
    const row = readRow(line, cwd);
    if (row) rows.push(row);
  }
  return rows;
}
