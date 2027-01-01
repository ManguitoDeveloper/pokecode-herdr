import * as fs from "fs/promises";
import { readTextFile } from "herdr";
import {
  CREATURE_CACHE,
  PACKS_REL,
  PENDING_CREATURES,
  SPRITE_REL,
  useCreatureFolder,
} from "../../assets/assets.js";

const PYTHON = "/usr/bin/python3";
const TOOL = "tools/sprites/unpack.py";
const TIMEOUT_MS = 600_000;
const VERSION = /^[0-9a-f]{16}$/;
const CREATURE_ID = /^\d{4}$/;

const listeners = new Set();

export function onCreatures(listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function announceCreatures() {
  for (const listener of [...listeners]) listener();
}

const folderOf = (version) => `${CREATURE_CACHE}/${version}`;

function parsed(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function namesIn(path) {
  try {
    return await fs.readdir(path);
  } catch {
    return [];
  }
}

async function hasPictures(folder) {
  for (const name of await namesIn(folder)) {
    if (CREATURE_ID.test(name) && (await namesIn(`${folder}/${name}`)).length > 0) return true;
  }
  return false;
}

async function newestOf(folder, names, exec) {
  if (names.length < 2) return names[0];
  const listed = await exec("/bin/ls", ["-1t", folder]).catch(() => null);
  const newest = String(listed?.stdout ?? "")
    .split("\n")
    .find((name) => names.includes(name));
  return newest ?? names.at(-1);
}

export async function findCreatures(base, exec, current = () => true) {
  const packed = await readTextFile(`${base}/${PACKS_REL}/version.json`).catch(() => "");
  if (packed === null) {
    if (current()) useCreatureFolder();
    return { indexed: false, base, current: false, finished: false };
  }
  const version = parsed(packed)?.version;
  const cache = `${base}/${CREATURE_CACHE}`;
  const finished = (await namesIn(cache)).filter((name) => VERSION.test(name)).sort();
  const ready = finished.includes(version);
  const shown = ready ? version : await newestOf(cache, finished, exec);
  const loose = shown === undefined && (await hasPictures(`${base}/${SPRITE_REL}`));
  const folder = shown === undefined ? PENDING_CREATURES : folderOf(shown);
  if (current()) useCreatureFolder(loose ? undefined : folder);
  return { indexed: true, base, current: ready, finished: finished.length > 0 };
}

function outcomeOf({ code, stdout }) {
  const answer = parsed(String(stdout).trim().split("\n").at(-1));
  if (code === 0 && answer?.ok === true && VERSION.test(answer.version)) return answer;
  return { ok: false, reason: typeof answer?.reason === "string" ? answer.reason : "failed" };
}

export async function unpackCreatures(base, exec, now = Date.now) {
  const args = ["-E", "-s", "-B", `${base}/${TOOL}`];
  args.push("--packs", `${base}/${PACKS_REL}`, "--cache", `${base}/${CREATURE_CACHE}`);
  const started = now();
  const outcome = await exec(PYTHON, args, { timeout: TIMEOUT_MS }).then(outcomeOf, () => ({
    ok: false,
    reason: "failed",
  }));
  if (outcome.ok) useCreatureFolder(folderOf(outcome.version));
  if (outcome.reason !== "failed" || now() - started < TIMEOUT_MS) return outcome;
  return { ok: false, reason: "timeout" };
}
