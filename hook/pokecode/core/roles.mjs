import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { cutLines } from "../../pokecode-cues.mjs";
import { INHERIT } from "./config.mjs";
import { safe } from "./ids.mjs";
import { label } from "./text.mjs";

const ROLE_MAX_BYTES = 64 * 1024;
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---/;

export const roleFoldersAbove = (cwd, folder) => {
  const dirs = [];
  let dir = cwd;
  for (let depth = 0; dir && depth < 8; depth++) {
    dirs.push(join(dir, folder, "agents"));
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  dirs.push(join(homedir(), folder, "agents"));
  return dirs;
};

const frontmatterValue = (block, key) => {
  const match = new RegExp(`^${key}:[ \\t]*(.+)$`, "m").exec(block);
  if (!match) return "";
  return match[1]
    .trim()
    .replace(/\s#.*$/, "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
};

export const roleConfig = (text) => {
  const block = cutLines(FRONTMATTER.exec(text)?.[1] ?? "");
  return { model: frontmatterValue(block, "model"), effort: frontmatterValue(block, "effort") };
};

const textAt = (path) => {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
    if (!fstatSync(fd).isFile()) return null;
    const buffer = Buffer.alloc(ROLE_MAX_BYTES);
    return buffer.toString("utf8", 0, readSync(fd, buffer, 0, ROLE_MAX_BYTES, 0));
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
};

/** @param {{ model?: string, effort?: string }} [found] */
const inherited = ({ model, effort } = {}) => ({
  model: label(model) || INHERIT,
  effort: label(effort) || INHERIT,
});

export const configured = (type, cwd, adapter) => {
  const name = safe(type);
  if (!name) return inherited();
  for (const dir of adapter.roleDirs(cwd)) {
    const text = textAt(join(dir, adapter.roleFile(name)));
    if (text !== null) return inherited(adapter.roleConfig(text));
  }
  return inherited();
};

export const retyped = (record, type, settings) =>
  type && type !== record.type ? { type, ...settings } : {};
