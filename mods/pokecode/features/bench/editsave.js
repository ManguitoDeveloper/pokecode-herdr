import { createHash } from "crypto";
import { unlink, writeFile } from "fs/promises";
import { writeTextFile } from "herdr";
import { exec as hostExec } from "../../shared/lib/io/commands.js";
import { canSave, canWrite, loadGuardConfig, resolveRepoPaths } from "./repos.js";
import { ensureCache, toolsRoot, realPath, runArgv } from "./viewerkit.js";

const PYTHON = "/usr/bin/python3";
const HELPER_TIMEOUT_MS = 30000;
const SAVE_DIR = "save";

const HELPER_EXIT = { stale: 3, refused: 5 };

export const READ_ONLY_REASONS = {
  encoding: "Read-only · not plain UTF-8",
  outside: "Read-only · not in a repo",
  protected: "Read-only · protected repo",
  path: "Read-only · path not writable",
  large: "Read-only · large file",
};

export const REFUSAL_TEXT = {
  encoding: "This file is not plain UTF-8 text, so it would not save back byte for byte.",
  outside: "This file is not inside a configured repo.",
  protected: "This repo is read-only here.",
  path: "This path cannot be written from the Workbench.",
  large: "This file is too large to edit here.",
};

const guards = new WeakMap();
let counter = 0;

export function sha256Of(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function utf8Length(text) {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    if (code >= 0x80 && code < 0x800) bytes += 2;
    if (code >= 0x800 && code < 0xd800) bytes += 3;
    if (code >= 0xdc00) bytes += 3;
    if (code >= 0xd800 && code < 0xdc00) {
      bytes += 4;
      index += 1;
    }
  }
  return bytes;
}

function roundTrips(text, bytes) {
  if (typeof text !== "string") return true;
  if (text.startsWith("\uFEFF")) return false;
  return utf8Length(text) === bytes;
}

export function guardFor(exec, config) {
  if (guards.has(config)) return guards.get(config);
  const pending = loadGuardConfig(exec, config).catch(() => null);
  guards.set(config, pending);
  pending.then((guard) => guard?.protectedRoots ?? guards.delete(config));
  return pending;
}

async function withRealPaths(exec, repo) {
  if (
    repo.realRoot !== null &&
    repo.realRoot !== undefined &&
    repo.realCommonDir !== null &&
    repo.realCommonDir !== undefined
  )
    return repo;
  return { ...repo, ...(await resolveRepoPaths(exec, repo.root)) };
}

export async function checkAccess({
  exec,
  repo,
  guard,
  path,
  bytes = 0,
  maxBytes = Infinity,
  text,
}) {
  if (repo === null || repo === undefined) return { ok: false, reason: "outside" };
  if (guard === null || guard === undefined) return { ok: false, reason: "protected" };
  if (bytes > maxBytes) return { ok: false, reason: "large" };
  if (!roundTrips(text, bytes)) return { ok: false, reason: "encoding" };
  const resolved = await withRealPaths(exec, repo);
  if (!canWrite(resolved, guard))
    return { ok: false, reason: "protected", ...(guard.refusal && { detail: guard.refusal }) };
  const real = await realPath(exec, path);
  if (real === null || !canSave(resolved, guard, real)) return { ok: false, reason: "path" };
  return { ok: true, real, root: resolved.realRoot };
}

async function attempt(task) {
  try {
    await task();
    return true;
  } catch {
    return false;
  }
}

function helperArgv({ helper, tmp, real, expected, root, saveDir, guard }) {
  const protect = guard.protectedRoots.flatMap((entry) => ["--protect", entry]);
  return [
    PYTHON,
    "-B",
    helper,
    tmp,
    real,
    sha256Of(expected),
    "--root",
    root,
    "--tmp-root",
    saveDir,
    ...protect,
  ];
}

function firstLine(text) {
  return String(text ?? "")
    .trim()
    .split("\n")[0];
}

async function viaHelper(request, access, deps) {
  const saveDir = await deps.saveDir();
  if (saveDir === null)
    return { ok: false, reason: "failed", detail: "the save folder is not available" };
  const tmp = `${saveDir}/${deps.stamp()}.tmp`;
  if (!(await attempt(() => deps.writeTmp(tmp, request.text)))) {
    return { ok: false, reason: "failed", detail: "the text could not be staged" };
  }
  const argv = helperArgv({
    helper: deps.helper,
    tmp,
    real: access.real,
    expected: request.expected,
    root: access.root,
    saveDir,
    guard: request.guard,
  });
  const result = await runArgv(deps.exec, argv, { timeout: HELPER_TIMEOUT_MS });
  await attempt(() => deps.removeTmp(tmp));
  if (result === null)
    return { ok: false, reason: "failed", detail: "the save helper did not start" };
  if (result.code === 0) return { ok: true, via: "helper" };
  if (result.code === HELPER_EXIT.stale) return { ok: false, reason: "stale" };
  if (result.code === HELPER_EXIT.refused)
    return { ok: false, reason: "refused", detail: firstLine(result.stderr) };
  return { ok: false, reason: "failed", detail: firstLine(result.stderr) };
}

export async function saveFile(request, deps) {
  const access = await checkAccess({
    exec: deps.exec,
    repo: request.repo,
    guard: request.guard,
    path: request.path,
  });
  if (!access.ok) return { ok: false, reason: "refused", detail: REFUSAL_TEXT[access.reason] };
  if (await attempt(() => deps.write(access.real, request.text, request.expected)))
    return { ok: true, via: "host" };
  return viaHelper(request, access, deps);
}

export function hostDeps(exec = hostExec) {
  return {
    exec,
    write: writeTextFile,
    saveDir: () => ensureCache(exec, SAVE_DIR),
    helper: `${toolsRoot()}/files/save.py`,
    writeTmp: (path, text) => writeFile(path, text),
    removeTmp: (path) => unlink(path),
    stamp: () => {
      counter += 1;
      return `${Date.now().toString(36)}-${counter}`;
    },
  };
}
