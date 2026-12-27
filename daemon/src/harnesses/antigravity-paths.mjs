import { lstat, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";

const PLACING = new Set(["Write", "Edit"]);
const WAIT_MS = 500;

const exists = (files, path) =>
  files.lstat(path).then(
    () => true,
    (error) => {
      if (error.code === "ENOENT") return false;
      throw error;
    }
  );

async function realOf(files, path) {
  const rest = [];
  let at = path;
  while (!(await exists(files, at))) {
    rest.unshift(basename(at));
    at = dirname(at);
  }
  return join(await files.realpath(at), ...rest);
}

const foldersAbove = (path) => {
  const folder = dirname(path);
  return folder === path ? [] : [...foldersAbove(folder), folder];
};

async function straight(files, path, cwd) {
  if (typeof path !== "string" || !isAbsolute(path)) return false;
  const real = await realOf(files, path);
  if (real === path) return true;
  if (!cwd) return false;
  const root = await files.realpath(cwd);
  for (const folder of foldersAbove(path))
    if ((await files.realpath(folder)) === root)
      return real === join(root, path.slice(folder.length));
  return false;
}

async function within(run, waitMs) {
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(resolve, waitMs, false);
  });
  try {
    return await Promise.race([run, late]);
  } finally {
    clearTimeout(timer);
  }
}

export function createPathCheck({ files = { lstat, realpath }, waitMs = WAIT_MS } = {}) {
  let flight = null;
  return (/** @type {string} */ path, /** @type {string | undefined} */ cwd) => {
    const key = JSON.stringify([path, cwd]);
    if (flight) return flight.key === key ? flight.answer : Promise.resolve(false);
    const run = straight(files, path, cwd)
      .catch(() => false)
      .finally(() => {
        flight = null;
      });
    flight = { key, answer: within(run, waitMs) };
    return flight.answer;
  };
}

const waits = (item) =>
  item.type === "tool" && item.running && PLACING.has(item.name) && item.input.plain === true;

/**
 * @template {{ settle: () => Promise<any[]>, items: () => any[], amend: (id: string, fields: object) => any[] }} T
 * @param {T} normalizer
 * @param {{ cwd?: string }} place
 * @param {ReturnType<typeof createPathCheck>} check
 */
export function withPathChecks(normalizer, { cwd }, check) {
  async function settle() {
    const events = await normalizer.settle();
    const last = normalizer.items().at(-1);
    if (!last || !waits(last)) return events;
    const { id, input } = last;
    const direct = await check(input.file_path, cwd);
    if (input.direct !== direct)
      events.push(...normalizer.amend(id, { input: { ...input, direct } }));
    return events;
  }

  return { ...normalizer, settle };
}
