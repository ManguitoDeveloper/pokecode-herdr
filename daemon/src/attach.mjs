import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, readFile, realpath, rm, stat, unlink } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import { HIDDEN_CHARS } from "./hidden.mjs";

const run = promisify(execFile);

const IMAGE_MAX_EDGE = 2000;
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const IMAGE_SOURCE_MAX_BYTES = 40 * 1024 * 1024;
export const MAX_ATTACHMENTS = 20;
const MAX_RELATIVE_PATH = 120;
const PASTE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** @public */
export const SIPS = "/usr/bin/sips";
const JPEG_QUALITY = 80;

const SIPS_TIMEOUT_MS = 30000;
const OSASCRIPT = "/usr/bin/osascript";
const HIDDEN_NAME = new RegExp(`[${HIDDEN_CHARS}"\\\\]`, "u");
const HEIC_BRANDS = ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"];

const CLIPBOARD_SCRIPT = `
function run(argv) {
  ObjC.import("AppKit");
  const name = argv[0];
  const base = argv[1];
  let board = $.NSPasteboard.generalPasteboard;
  if (name !== "") board = $.NSPasteboard.pasteboardWithName(name);
  const kinds = [["png", $.NSPasteboardTypePNG], ["tiff", $.NSPasteboardTypeTIFF]];
  for (const [extension, type] of kinds) {
    const data = board.dataForType(type);
    if (data.js !== undefined && data.length > 0) {
      const target = base + "." + extension;
      data.writeToFileAtomically(target, true);
      return target;
    }
  }
  return "";
}
`;

export class AttachError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const startsWith = (buffer, bytes, offset = 0) =>
  bytes.every((byte, index) => buffer[offset + index] === byte);
const ascii = (text) => [...text].map((char) => char.charCodeAt(0));

const SIGNATURES = [
  {
    mime: "image/png",
    native: true,
    test: (buffer) => startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  },
  { mime: "image/jpeg", native: true, test: (buffer) => startsWith(buffer, [0xff, 0xd8, 0xff]) },
  {
    mime: "image/gif",
    native: true,
    test: (buffer) => startsWith(buffer, ascii("GIF87a")) || startsWith(buffer, ascii("GIF89a")),
  },
  {
    mime: "image/webp",
    native: true,
    test: (buffer) => startsWith(buffer, ascii("RIFF")) && startsWith(buffer, ascii("WEBP"), 8),
  },
  {
    mime: "image/heic",
    native: false,
    test: (buffer) =>
      startsWith(buffer, ascii("ftyp"), 4) &&
      HEIC_BRANDS.includes(buffer.toString("latin1", 8, 12)),
  },
  {
    mime: "image/tiff",
    native: false,
    test: (buffer) =>
      startsWith(buffer, [0x49, 0x49, 0x2a, 0x00]) || startsWith(buffer, [0x4d, 0x4d, 0x00, 0x2a]),
  },
  { mime: "image/bmp", native: false, test: (buffer) => startsWith(buffer, ascii("BM")) },
];

export function sniffImage(buffer) {
  const found = SIGNATURES.find((signature) => signature.test(buffer));
  if (!found) return null;
  return { mime: found.mime, native: found.native };
}

const defaultSips = (args) =>
  run(SIPS, args, { timeout: SIPS_TIMEOUT_MS }).then(
    ({ stdout }) => stdout,
    () => {
      throw new AttachError("bad_args", "image could not be processed");
    }
  );

async function dimensions(path, sips) {
  const stdout = await sips(["-g", "pixelWidth", "-g", "pixelHeight", path]);
  const width = Number(/pixelWidth:\s*(\d+)/.exec(stdout)?.[1]);
  const height = Number(/pixelHeight:\s*(\d+)/.exec(stdout)?.[1]);
  if (!(width > 0) || !(height > 0)) throw new AttachError("bad_args", "unreadable image");
  return { width, height };
}

/**
 * @param {string} source
 * @param {{ format: string, edge?: number, quality?: number, workDir: string, sips: any }} options
 */
async function render(source, { format, edge, quality, workDir, sips }) {
  const out = join(workDir, `.render-${randomUUID()}`);
  const args = ["-s", "format", format];
  if (quality) args.push("-s", "formatOptions", String(quality));
  if (edge) args.push("-Z", String(edge));
  try {
    await sips([...args, source, "--out", out]);
    return await readFile(out);
  } finally {
    await unlink(out).catch(() => {});
  }
}

async function readSource(path) {
  let info;
  try {
    info = await stat(path);
  } catch {
    throw new AttachError("path", `no such file: ${path}`);
  }
  if (!info.isFile()) throw new AttachError("path", `not a file: ${path}`);
  if (info.size > IMAGE_SOURCE_MAX_BYTES)
    throw new AttachError("bad_args", `image too large: ${basename(path)}`);
  return readFile(path);
}

function formatFor(kind) {
  if (kind.mime === "image/jpeg") return { format: "jpeg", mime: "image/jpeg" };
  return { format: "png", mime: "image/png" };
}

export async function prepareImage(path, { workDir, sips = defaultSips }) {
  const original = await readSource(path);
  const kind = sniffImage(original);
  if (!kind) throw new AttachError("bad_args", `not an image: ${basename(path)}`);
  const { width, height } = await dimensions(path, sips);
  let edge = null;
  if (Math.max(width, height) > IMAGE_MAX_EDGE) edge = IMAGE_MAX_EDGE;
  let buffer = original;
  let mime = kind.mime;
  if (edge || !kind.native) {
    const target = formatFor(kind);
    buffer = await render(path, { format: target.format, edge, workDir, sips });
    mime = target.mime;
  }
  if (buffer.length > IMAGE_MAX_BYTES) {
    buffer = await render(path, { format: "jpeg", edge, quality: JPEG_QUALITY, workDir, sips });
    mime = "image/jpeg";
  }
  if (buffer.length > IMAGE_MAX_BYTES)
    throw new AttachError("bad_args", `image too large: ${basename(path)}`);
  return { name: basename(path), bytes: buffer.length, mime, data: buffer.toString("base64") };
}

const imageBlock = ({ mime, data }) => ({
  type: "image",
  source: { type: "base64", media_type: mime, data },
});

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const within = (path, root) => path === root || path.startsWith(`${root}/`);

const hasDotDot = (path) => path.split("/").includes("..");

function refuseDotDot(path) {
  if (hasDotDot(path)) throw new AttachError("path", `${basename(path)} has a ".." in its path`);
}

async function repoTop(absolute) {
  let at = dirname(absolute);
  while (at !== dirname(at)) {
    const marker = join(at, ".git");
    const found = await lstat(marker).then(
      () => true,
      (error) => {
        if (error.code === "ENOENT" || error.code === "ENOTDIR") return false;
        throw new AttachError("path", `cannot read ${marker}`);
      }
    );
    if (found) return at;
    at = dirname(at);
  }
  return null;
}

async function inPasteFolder(absolute, real, workDir) {
  if (typeof workDir !== "string" || workDir === "") return false;
  const lexical = resolve(workDir);
  const folder = await realpath(lexical).catch(() => null);
  if (folder === null) return false;
  return within(absolute, lexical) && within(real, folder);
}

export async function confinePath(path, cwd, workDir) {
  refuseDotDot(path);
  const absolute = resolve(cwd, path);
  const real = await realpath(absolute).catch(() => null);
  if (real === null) throw new AttachError("path", `no such file: ${path}`);
  const pasted = await inPasteFolder(absolute, real, workDir);
  if (!pasted && real !== absolute)
    throw new AttachError("path", `${basename(absolute)} goes through a link`);
  const info = await stat(real);
  if (info.isFile() && info.nlink > 1)
    throw new AttachError("path", `${basename(absolute)} is linked elsewhere`);
  return absolute;
}

function shownPath(path, cwd) {
  const inside = relative(cwd, path);
  if (inside !== "" && !inside.startsWith("..") && !isAbsolute(inside)) return inside;
  return path;
}

async function limitedPath(absolute, cwd) {
  const shown = shownPath(absolute, cwd);
  if (shown !== absolute) return shown;
  const top = await repoTop(absolute);
  if (top === null) return absolute;
  return relative(top, absolute);
}

function mention(path, cwd) {
  const shown = shownPath(path, cwd);
  if (/\s/.test(shown) || !/\w$/.test(shown)) return `@"${shown}"`;
  return `@${shown}`;
}

const mentioned = (text, reference) =>
  new RegExp(`(^|\\s)${escapeRegExp(reference)}(?=\\s|$)`).test(text);

export async function resolveFile(path, cwd) {
  refuseDotDot(path);
  const absolute = resolve(cwd, path);
  if (HIDDEN_NAME.test(absolute))
    throw new AttachError(
      "bad_args",
      `name has hidden characters or quotes: ${basename(absolute)}`
    );
  if ((await limitedPath(absolute, cwd)).length > MAX_RELATIVE_PATH)
    throw new AttachError(
      "bad_args",
      `path is longer than ${MAX_RELATIVE_PATH} characters: ${basename(absolute)}`
    );
  try {
    await stat(absolute);
  } catch {
    throw new AttachError("path", `no such file: ${path}`);
  }
  await confinePath(absolute, cwd);
  return { path: absolute, mention: mention(absolute, cwd) };
}

function checkCounts(images, files) {
  if (images.length > MAX_ATTACHMENTS || files.length > MAX_ATTACHMENTS) {
    throw new AttachError(
      "bad_args",
      `at most ${MAX_ATTACHMENTS} images and ${MAX_ATTACHMENTS} files per message`
    );
  }
}

/** @param {{ text?: string, images?: any[], files?: any[], cwd: string, workDir: string, sips?: any }} options */
export async function buildUserMessage({ text = "", images = [], files = [], cwd, workDir, sips }) {
  checkCounts(images, files);
  const prepared = await Promise.all(
    images.map(async (path) =>
      prepareImage(await confinePath(path, cwd, workDir), { workDir, sips })
    )
  );
  const resolved = await Promise.all(files.map((path) => resolveFile(path, cwd)));
  const missing = resolved
    .map((file) => file.mention)
    .filter((reference) => !mentioned(text, reference));
  const finalText = [text, ...missing].filter((part) => part !== "").join("\n");
  if (finalText === "" && prepared.length === 0) throw new AttachError("bad_args", "empty message");
  /** @type {string | any[]} */
  let content = finalText;
  if (prepared.length > 0) {
    content = prepared.map(imageBlock);
    if (finalText !== "") content.push({ type: "text", text: finalText });
  }
  return {
    message: { type: "user", message: { role: "user", content }, parent_tool_use_id: null },
    text: finalText,
    images: prepared.map(({ name, bytes }) => ({ name, bytes })),
    files: resolved.map((file) => file.path),
  };
}

export function clipboardReader(pasteboard = "") {
  return async (base) => {
    const { stdout } = await run(
      OSASCRIPT,
      ["-l", "JavaScript", "-e", CLIPBOARD_SCRIPT, pasteboard, base],
      { timeout: SIPS_TIMEOUT_MS }
    );
    const written = stdout.trim();
    if (written === "") return null;
    return written;
  };
}

export async function savePastedImage({ pasteDir, read = clipboardReader(), id = randomUUID() }) {
  await mkdir(pasteDir, { recursive: true, mode: 0o700 });
  return read(join(pasteDir, id));
}

export async function prunePaste(pasteDir, { maxAgeMs = PASTE_MAX_AGE_MS, now = Date.now() } = {}) {
  let names;
  try {
    names = await readdir(pasteDir);
  } catch (error) {
    if (error.code === "ENOENT") return 0;
    throw error;
  }
  let removed = 0;
  for (const name of names) {
    const path = join(pasteDir, name);
    const info = await stat(path).catch(() => null);
    if (info?.isFile() && now - info.mtimeMs > maxAgeMs) {
      await rm(path, { force: true });
      removed += 1;
    }
  }
  return removed;
}
