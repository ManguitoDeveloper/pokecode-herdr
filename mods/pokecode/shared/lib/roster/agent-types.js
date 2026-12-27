const TYPE_NAME = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const MARKDOWN = /\.md$/;
const NAME_KEY = "name:";
const QUOTED = /^(["'])(.*)\1$/;
const FENCE = "---";
const HEAD_BYTES = 4096;
const MAX_ROLE_FILES = 64;
const RESERVED = new Set(["unknown", "kinds"]);

export function isAgentType(name) {
  return typeof name === "string" && TYPE_NAME.test(name) && !RESERVED.has(name);
}

export function kindLabel(name) {
  const words = String(name)
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim();
  if (words === "") return String(name);
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
}

export function agentDirs(home, cwds, folder = ".claude/agents") {
  const dirs = [`${home}/${folder}`];
  for (const cwd of cwds) if (typeof cwd === "string" && cwd !== "") dirs.push(`${cwd}/${folder}`);
  return [...new Set(dirs)];
}

export function frontmatterName(text) {
  const lines = String(text ?? "").split("\n");
  if (lines[0].trim() !== FENCE) return null;
  for (const line of lines.slice(1)) {
    if (line.trim() === FENCE) return null;
    if (!line.startsWith(NAME_KEY)) continue;
    const value = line.slice(NAME_KEY.length).trim();
    if (value !== "") return value.replace(QUOTED, "$2");
  }
  return null;
}

async function readOr(read, empty) {
  try {
    return await read();
  } catch {
    return empty;
  }
}

async function typeOf(path, fallback, readFile) {
  const text = readFile === null ? null : await readOr(() => readFile(path), null);
  if (text === null) return { type: fallback, read: false };
  const name = frontmatterName(text.slice(0, HEAD_BYTES));
  return { type: isAgentType(name) ? name : fallback, read: true };
}

function roleFiles(dir, entries, suffix) {
  const nested = suffix.startsWith("/");
  const names = nested ? entries : entries.filter((item) => MARKDOWN.test(item));
  return names.slice(0, MAX_ROLE_FILES).map((name) => ({
    path: nested ? `${dir}/${name}${suffix}` : `${dir}/${name}`,
    fallback: name.replace(MARKDOWN, ""),
    nested,
  }));
}

/**
 * @param {{ dirs: string[], suffix?: string, readdir: (dir: string) => Promise<string[]>, readFile: (path: string) => Promise<string>, stat: (paths: string[]) => Promise<Map<string, string>>, cache: Map<string, string>, exists?: (dir: string) => Promise<boolean> }} io
 */
export async function scanAgentTypes({
  dirs,
  suffix = ".md",
  readdir,
  readFile,
  stat,
  cache,
  exists = async () => true,
}) {
  const names = new Set();
  for (const dir of dirs) {
    if (!(await readOr(() => exists(dir), false))) continue;
    const entries = await readOr(() => readdir(dir), []);
    const files = roleFiles(dir, entries, suffix);
    const unread = files.map(({ path }) => path).filter((path) => !cache.has(path));
    const regular = await stat(unread).catch(() => new Map());
    for (const { path, fallback, nested } of files) {
      let type = cache.get(path);
      if (type === undefined) {
        const found = await typeOf(path, fallback, regular.has(path) ? readFile : null);
        if (nested && !found.read) continue;
        type = found.type;
        if (found.read) cache.set(path, type);
      }
      if (isAgentType(type)) names.add(type);
    }
  }
  return [...names].sort();
}
