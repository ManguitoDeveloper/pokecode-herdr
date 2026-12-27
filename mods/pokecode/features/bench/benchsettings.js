import { modPath } from "../../shared/assets/assets.js";
import { exec } from "../../shared/lib/io/commands.js";
import { BENCH_CONFIG, parseObject } from "./benchmodel.js";

const BENCH_LOCAL = modPath(".pokecode-bench.json");

function isGroup(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const OPEN_MAPS = new Set(["repoSpecies"]);

function unknownKey(shipped, local, prefix = "") {
  for (const [key, value] of Object.entries(local)) {
    const name = `${prefix}${key}`;
    if (!Object.hasOwn(shipped, key)) return name;
    if (OPEN_MAPS.has(name) || !isGroup(shipped[key]) || !isGroup(value)) continue;
    const inner = unknownKey(shipped[key], value, `${name}.`);
    if (inner !== null) return inner;
  }
  return null;
}

function mergeSettings(shipped, local) {
  const merged = { ...shipped };
  for (const [key, value] of Object.entries(local)) {
    if (isGroup(merged[key]) && isGroup(value)) {
      merged[key] = mergeSettings(merged[key], value);
      continue;
    }
    merged[key] = value;
  }
  return merged;
}

async function isThere(path) {
  const found = await exec("/bin/ls", ["-d", path]);
  return found.stdout.trim() !== "" || (found.code !== 0 && found.code !== 1);
}

const unlessThere = async (path) => ((await isThere(path)) ? null : {});

/**
 * @param {(path: string) => Promise<string | null>} read
 * @param {string} path
 * @param {(path: string) => Promise<object | null>} [unread]
 */
async function readSettingsFile(read, path, unread = async () => ({})) {
  try {
    const text = await read(path);
    if (text === null || text === undefined) return await unread(path);
    return parseObject(text);
  } catch {
    return null;
  }
}

function problemOf(shipped, local) {
  if (shipped === null) return `bench.json cannot be read as settings`;
  if (local === null) return ".pokecode-bench.json cannot be read as settings";
  const unknown = unknownKey(shipped, local);
  if (unknown === null) return null;
  return `.pokecode-bench.json has an unknown setting, ${unknown}`;
}

/**
 * @param {(path: string) => Promise<string | null>} read
 * @param {string} root
 * @returns {Promise<string>}
 */
export async function readBenchText(read, root) {
  const shipped = await readSettingsFile(read, `${root}/${BENCH_CONFIG}`);
  const local = await readSettingsFile(read, `${root}/${BENCH_LOCAL}`, unlessThere);
  const merged = mergeSettings(shipped ?? {}, local ?? {});
  const problem = problemOf(shipped, local);
  if (problem === null) return JSON.stringify(merged);
  console.error(`Saving and committing are off: ${problem}`);
  return JSON.stringify({ ...merged, writesBlocked: problem });
}
