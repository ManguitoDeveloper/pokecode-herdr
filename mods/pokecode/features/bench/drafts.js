import { unlink, writeFile } from "fs/promises";
import { readTextFile } from "herdr";
import { exec as hostExec } from "../../shared/lib/io/commands.js";
import { cacheRoot, ensureCache } from "./viewerkit.js";

const SUB = "drafts";
const NAME_MAX = 40;

function hashOf(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function draftKey(path) {
  const name = String(path)
    .slice(String(path).lastIndexOf("/") + 1)
    .replace(/[^A-Za-z0-9._-]/g, "_");
  return `${hashOf(String(path))}-${name.slice(0, NAME_MAX)}`;
}

/** @public */
export function draftFile(path) {
  return `${cacheRoot()}/${SUB}/${draftKey(path)}.json`;
}

function packDraft({ path, text, base, at }) {
  return JSON.stringify({ path, text, base, at });
}

function parseDraft(raw, path) {
  let value = null;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (
    !value ||
    value.path !== path ||
    typeof value.text !== "string" ||
    typeof value.base !== "string"
  )
    return null;
  return { text: value.text, base: value.base, at: Number(value.at) || 0 };
}

export function hostDraftDeps(exec = hostExec) {
  return {
    dir: () => ensureCache(exec, SUB),
    write: (file, text) => writeFile(file, text),
    read: (file) => readTextFile(file),
    remove: (file) => unlink(file),
  };
}

export async function storeDraft(deps, draft) {
  try {
    if ((await deps.dir()) === null) return false;
    await deps.write(draftFile(draft.path), packDraft(draft));
    return true;
  } catch {
    return false;
  }
}

export async function findDraft(deps, path, loaded) {
  try {
    const raw = await deps.read(draftFile(path));
    if (typeof raw !== "string") return null;
    const draft = parseDraft(raw, path);
    if (draft === null || draft.text === loaded) return null;
    return draft;
  } catch {
    return null;
  }
}

export async function dropDraft(deps, path) {
  try {
    await deps.remove(draftFile(path));
  } catch {
    return;
  }
}
