import { PIXEL_FACTORS } from "./zoom.js";

const MEDIA_TOOLS = "tools/media";
const DISPLAY_MAX = 4096;

const SIPS = "/usr/bin/sips";
const QLMANAGE = "/usr/bin/qlmanage";
const PYTHON = "/usr/bin/python3";
const OSASCRIPT = "/usr/bin/osascript";
const OPEN = "/usr/bin/open";
const MKDIR = "/bin/mkdir";
const MOVE = "/bin/mv";
const RMDIR = "/bin/rmdir";
const EDITOR_APP = "Visual Studio Code";
const TOOL_TIMEOUT_MS = 30000;

function absolute(path) {
  const text = String(path ?? "");
  if (!text.startsWith("/")) throw new RangeError(`not an absolute path: ${text}`);
  return text;
}

function baseName(path) {
  return path.slice(path.lastIndexOf("/") + 1);
}

function isSvg(path) {
  return path.toLowerCase().endsWith(".svg");
}

async function run(exec, argv, timeout = TOOL_TIMEOUT_MS) {
  try {
    const result = await exec(argv[0], argv.slice(1), { timeout });
    return result.code === 0;
  } catch {
    return false;
  }
}

/** @public */
export function svgWorkDir(out) {
  return `${absolute(out)}.ql`;
}

/** @public */
export function svgOutput(source, out) {
  return `${svgWorkDir(out)}/${baseName(absolute(source))}.png`;
}

export function thumbnailArgv(source, out, size) {
  absolute(source);
  absolute(out);
  if (isSvg(source)) return [QLMANAGE, "-t", "-s", String(size), "-o", svgWorkDir(out), source];
  return [SIPS, "-s", "format", "png", "-Z", String(size), source, "--out", out];
}

export function sizeArgv(path) {
  return [SIPS, "-g", "pixelWidth", "-g", "pixelHeight", absolute(path)];
}

export function parseSipsSize(stdout) {
  const width = /pixelWidth:\s*(\d+)/.exec(String(stdout ?? ""));
  const height = /pixelHeight:\s*(\d+)/.exec(String(stdout ?? ""));
  if (!width || !height) return null;
  return { width: Number(width[1]), height: Number(height[1]) };
}

export function displayCopyArgv(source, out, size = null) {
  absolute(source);
  absolute(out);
  if (isSvg(source)) return thumbnailArgv(source, out, DISPLAY_MAX);
  const shrink = [];
  if (size && Math.max(size.width, size.height) > DISPLAY_MAX)
    shrink.push("-Z", String(DISPLAY_MAX));
  return [SIPS, "-s", "format", "png", ...shrink, source, "--out", out];
}

/** @public */
export function pixelCopyArgv(source, out, factor, tools = MEDIA_TOOLS) {
  if (!PIXEL_FACTORS.includes(factor)) throw new RangeError(`unsupported pixel factor: ${factor}`);
  return [PYTHON, "-B", `${tools}/pixelzoom.py`, absolute(source), absolute(out), String(factor)];
}

/** @public */
export function copyImageArgv(path, tools = MEDIA_TOOLS) {
  return [OSASCRIPT, "-l", "JavaScript", `${tools}/copy-image.jxa`, absolute(path)];
}

export function revealArgv(path) {
  return [OPEN, "-R", absolute(path)];
}

export function editorArgv(path, line = 0, col = 0) {
  let place = "";
  if (line > 0) place = `:${line}`;
  if (line > 0 && col > 0) place += `:${col}`;
  return ["code", "-g", `${absolute(path)}${place}`];
}

export function editorFallbackArgv(path) {
  return [OPEN, "-a", EDITOR_APP, absolute(path)];
}

async function measure(exec, source) {
  try {
    const argv = sizeArgv(source);
    const result = await exec(argv[0], argv.slice(1), { timeout: TOOL_TIMEOUT_MS });
    return parseSipsSize(result.stdout);
  } catch {
    return null;
  }
}

async function renderSvg(exec, source, out, size) {
  const dir = svgWorkDir(out);
  const made = await run(exec, [MKDIR, "-p", dir]);
  const rendered = made && (await run(exec, thumbnailArgv(source, out, size)));
  const moved = rendered && (await run(exec, [MOVE, "-f", svgOutput(source, out), out]));
  await run(exec, [RMDIR, dir]);
  if (moved) return out;
  return null;
}

export async function makeThumbnail(exec, source, out, size) {
  if (isSvg(source)) return renderSvg(exec, source, out, size);
  if (await run(exec, thumbnailArgv(source, out, size))) return out;
  return null;
}

export async function makeDisplayCopy(exec, source, out) {
  if (isSvg(source)) return renderSvg(exec, source, out, DISPLAY_MAX);
  const size = await measure(exec, source);
  if (await run(exec, displayCopyArgv(source, out, size))) return out;
  return null;
}

export async function makePixelCopy(exec, source, out, factor, tools = MEDIA_TOOLS) {
  if (await run(exec, pixelCopyArgv(source, out, factor, tools))) return out;
  return null;
}

export function copyImage(exec, path, tools = MEDIA_TOOLS) {
  return run(exec, copyImageArgv(path, tools));
}

export function reveal(exec, path) {
  return run(exec, revealArgv(path));
}

export async function openInEditor(exec, path, line = 0, col = 0) {
  if (await run(exec, editorArgv(path, line, col))) return true;
  return run(exec, editorFallbackArgv(path));
}
