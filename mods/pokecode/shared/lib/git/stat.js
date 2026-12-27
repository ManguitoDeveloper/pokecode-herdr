import { gitArgs, parseShortstat } from "./git.js";

const NOT_A_REPOSITORY = 128;
const NO_CONFIG_MATCH = 1;
const UNTRUSTED_FOLDER = ["-c", "safe.bareRepository=explicit"];
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const NO_ATTRIBUTES = [`--attr-source=${EMPTY_TREE}`, "-c", "core.attributesFile=/dev/null"];
const FILTER_KEYS = "^filter\\..*\\.(clean|smudge|process)$";
const FILTER_KEY = /^filter\.(.+)\.(?:clean|smudge|process)$/;
const SAFE_FILTER_NAME = /^[A-Za-z0-9._-]+$/;

export const guardedGit = (...args) => gitArgs(...UNTRUSTED_FOLDER, ...args);

export async function attempt(run) {
  try {
    return await run();
  } catch {
    return { code: NOT_A_REPOSITORY, stdout: "" };
  }
}

async function filterOverrides(exec, where) {
  const keys = await attempt(() =>
    exec("git", guardedGit("config", "--name-only", "--get-regexp", FILTER_KEYS), where)
  );
  if (keys.code === NO_CONFIG_MATCH) return [];
  if (keys.code !== 0) return null;
  const names = new Set(
    keys.stdout.split("\n").flatMap((line) => FILTER_KEY.exec(line.trim())?.slice(1) ?? [])
  );
  if ([...names].some((name) => !SAFE_FILTER_NAME.test(name))) return null;
  return [...names].flatMap((name) =>
    ["clean", "smudge", "process"].flatMap((variable) => ["-c", `filter.${name}.${variable}=`])
  );
}

async function readStat(exec, where) {
  const overrides = await filterOverrides(exec, where);
  if (overrides === null) return null;
  const result = await attempt(() =>
    exec(
      "git",
      guardedGit(
        ...NO_ATTRIBUTES,
        ...overrides,
        "diff",
        "--no-ext-diff",
        "--no-textconv",
        "--shortstat",
        "HEAD"
      ),
      where
    )
  );
  if (result.code !== 0) return null;
  return parseShortstat(result.stdout);
}

export function createGitStat({ exec, now = Date.now, timeout = 5000 }) {
  const known = new Map();
  const reading = new Map();

  const read = (cwd) => {
    const running = reading.get(cwd);
    if (running !== undefined) return running;
    const pending = readStat(exec, { cwd, timeout })
      .then((stat) => {
        const entry = { at: now(), stat };
        known.set(cwd, entry);
        return entry;
      })
      .finally(() => reading.delete(cwd));
    reading.set(cwd, pending);
    return pending;
  };

  return {
    stat(cwd, { maxAge = 0 } = {}) {
      const entry = known.get(cwd);
      if (entry !== undefined && now() - entry.at < maxAge) return Promise.resolve(entry);
      return read(cwd);
    },
  };
}
