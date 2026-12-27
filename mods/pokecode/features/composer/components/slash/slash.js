import { stripHidden } from "../../../../shared/utils/file-names.js";
import { BUILTIN_COMMANDS } from "./slash.constants.js";
import { BUILTIN_HINTS } from "./utils/hints.constants.js";

export const REFRESH_MS = 20000;

const HEAD_BYTES = 4096;
const BATCH = 80;
const EXEC_TIMEOUT_MS = 8000;
const DESCRIPTION_MAX = 200;
const HINT_MAX = 80;
const NAME = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;
const FRONT_FENCE = /^---[ \t]*\r?\n/;
const KEY_LINE = /^([A-Za-z][\w-]*):[ \t]*(.*)$/;
const BLOCK_MARK = /^[>|][+-]?\d*$/;
const HEADING = /^#+\s*/;

const unquote = (value) => {
  const quote = value[0];
  if ((quote === '"' || quote === "'") && value.length >= 2 && value.at(-1) === quote)
    return value.slice(1, -1);
  return value;
};

const clean = (text, max) => stripHidden(text).replace(/\s+/g, " ").trim().slice(0, max);

export function parseFrontmatter(text) {
  const open = FRONT_FENCE.exec(text);
  if (!open) return { fields: {}, body: text };
  const lines = text.slice(open[0].length).split(/\r?\n/);
  const fields = {};
  let key = null;
  let block = false;
  let at = 0;
  for (; at < lines.length; at += 1) {
    const line = lines[at];
    if (/^---[ \t]*$/.test(line)) break;
    const found = KEY_LINE.exec(line);
    if (found && !/^[ \t]/.test(line)) {
      key = found[1];
      block = BLOCK_MARK.test(found[2]);
      fields[key] = block ? "" : unquote(found[2].trim());
    }
    if (!found && key !== null && /^[ \t]+\S/.test(line))
      fields[key] = `${fields[key]} ${line.trim()}`.trim();
  }
  return { fields, body: lines.slice(at + 1).join("\n") };
}

function firstLine(body) {
  for (const line of body.split(/\r?\n/)) {
    const text = line.replace(HEADING, "").trim();
    if (text !== "") return text;
  }
  return "";
}

export function commandNameOf(root, file) {
  const relative = file.slice(root.length).replace(/^\/+/, "").replace(/\.md$/i, "");
  return relative.split("/").join(":");
}

export function skillNameOf(file, fields) {
  const folder = file.split("/").slice(-2, -1)[0] ?? "";
  return fields.name ? fields.name : folder;
}

function entryOf({ name, fields, body, origin }) {
  if (!NAME.test(name)) return null;
  const description = clean(fields.description || firstLine(body), DESCRIPTION_MAX);
  return {
    name,
    description,
    argumentHint: clean(fields["argument-hint"] ?? "", HINT_MAX),
    aliases: [],
    origin,
  };
}

export function commandEntry({ root, file, text, origin }) {
  const { fields, body } = parseFrontmatter(text);
  return entryOf({ name: commandNameOf(root, file), fields, body, origin });
}

export function skillEntry({ file, text, origin }) {
  const { fields, body } = parseFrontmatter(text);
  return entryOf({ name: skillNameOf(file, fields), fields, body, origin });
}

export function splitHeads(stdout, files) {
  const heads = new Map();
  let cursor = 0;
  const marks = files.map((file) => {
    const at = stdout.indexOf(`==> ${file} <==\n`, cursor);
    if (at !== -1) cursor = at + 1;
    return { file, at };
  });
  marks.forEach((mark, index) => {
    if (mark.at === -1) return;
    const start = mark.at + `==> ${mark.file} <==\n`.length;
    const next = marks.slice(index + 1).find((later) => later.at !== -1);
    heads.set(mark.file, stdout.slice(start, next ? next.at : stdout.length));
  });
  return heads;
}

export function parseStats(stdout) {
  const stats = [];
  for (const line of String(stdout ?? "").split("\n")) {
    const tab = line.indexOf("\t");
    const mtime = Number(line.slice(0, tab));
    if (tab > 0 && Number.isFinite(mtime) && !line.includes("==>"))
      stats.push({ mtime, file: line.slice(tab + 1) });
  }
  return stats;
}

function pluginRoots(installed, enabled, cwd) {
  const roots = [];
  for (const [key, entries] of Object.entries(installed?.plugins ?? {})) {
    if (enabled[key] !== true || !Array.isArray(entries)) continue;
    const usable = entries.find(
      (entry) =>
        typeof entry?.installPath === "string" &&
        (entry.scope === "user" || entry.projectPath === cwd)
    );
    if (usable) roots.push({ plugin: key.split("@")[0], dir: usable.installPath });
  }
  return roots;
}

function enabledOf(...settings) {
  return Object.assign({}, ...settings.map((entry) => entry?.enabledPlugins ?? {}));
}

async function readJson(readTextFile, path) {
  const text = await readTextFile(path).catch(() => null);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function sourceRoots({ home, cwd, plugins }) {
  const claude = `${home}/.claude`;
  const project = `${cwd}/.claude`;
  const commands = [
    { dir: `${claude}/commands`, origin: "user", prefix: "" },
    { dir: `${project}/commands`, origin: "project", prefix: "" },
  ];
  const skills = [
    { dir: `${claude}/skills`, origin: "user", prefix: "" },
    { dir: `${project}/skills`, origin: "project", prefix: "" },
  ];
  for (const plugin of plugins) {
    commands.push({ dir: `${plugin.dir}/commands`, origin: "plugin", prefix: `${plugin.plugin}:` });
    skills.push({ dir: `${plugin.dir}/skills`, origin: "plugin", prefix: `${plugin.plugin}:` });
  }
  return { commands, skills };
}

function rootOf(roots, file) {
  return roots.find((root) => file.startsWith(`${root.dir}/`));
}

export function terminalCommands(local) {
  const order = ["project", "user", "skill", "plugin"];
  const byName = (a, b) => a.name.localeCompare(b.name);
  const custom = order.flatMap((origin) =>
    local.filter((entry) => entry.origin === origin).sort(byName)
  );
  const taken = new Set(custom.map((entry) => entry.name));
  const builtin = BUILTIN_COMMANDS.filter((entry) => !taken.has(entry.name)).map((entry) => ({
    ...entry,
    ...BUILTIN_HINTS[entry.name],
    origin: "builtin",
  }));
  return [...custom, ...builtin];
}

export function createSlashSources({
  exec,
  readTextFile,
  home,
  now = Date.now,
  intervalMs = REFRESH_MS,
}) {
  const heads = new Map();
  const stamps = new Map();
  const state = new Map();

  const list = async (kind, roots) => {
    const dirs = roots.map((root) => root.dir);
    const shape =
      kind === "skills"
        ? ["-mindepth", "2", "-maxdepth", "2", "-type", "f", "-name", "SKILL.md"]
        : ["-type", "f", "-name", "*.md"];
    const result = await exec(
      "/usr/bin/find",
      ["-L", ...dirs, ...shape, "-exec", "/usr/bin/stat", "-f", "%m\t%N", "{}", "+"],
      { timeout: EXEC_TIMEOUT_MS }
    );
    return parseStats(result.stdout);
  };

  const readHeads = async (files) => {
    for (let at = 0; at < files.length; at += BATCH) {
      const batch = files.slice(at, at + BATCH);
      const padded = batch.length === 1 ? [...batch, "/dev/null"] : batch;
      const result = await exec("/usr/bin/head", ["-c", String(HEAD_BYTES), ...padded], {
        timeout: EXEC_TIMEOUT_MS,
      }).catch(() => null);
      if (result === null) continue;
      const found = splitHeads(result.stdout, padded);
      for (const file of batch) if (found.has(file)) heads.set(file, found.get(file));
    }
  };

  const gather = async (kind, roots) => {
    const stats = await list(kind, roots);
    const fresh = stats.filter(
      (stat) => stamps.get(stat.file) !== stat.mtime || !heads.has(stat.file)
    );
    await readHeads(fresh.map((stat) => stat.file));
    for (const stat of fresh) stamps.set(stat.file, stat.mtime);
    return stats;
  };

  const entriesOf = (kind, roots, stats) => {
    const entries = [];
    for (const stat of stats) {
      const root = rootOf(roots, stat.file);
      const text = heads.get(stat.file);
      if (!root || text === undefined) continue;
      const input = { root: root.dir, file: stat.file, text, origin: root.origin };
      const entry = kind === "skills" ? skillEntry(input) : commandEntry(input);
      if (entry) entries.push({ ...entry, name: `${root.prefix}${entry.name}` });
    }
    return entries;
  };

  const build = async (cwd) => {
    const installed = await readJson(
      readTextFile,
      `${home}/.claude/plugins/installed_plugins.json`
    );
    const user = await readJson(readTextFile, `${home}/.claude/settings.json`);
    const project = await readJson(readTextFile, `${cwd}/.claude/settings.json`);
    const local = await readJson(readTextFile, `${cwd}/.claude/settings.local.json`);
    const plugins = pluginRoots(installed, enabledOf(user, project, local), cwd);
    const roots = sourceRoots({ home, cwd, plugins });
    const commandStats = await gather("commands", roots.commands);
    const skillStats = await gather("skills", roots.skills);
    return [
      ...entriesOf("commands", roots.commands, commandStats),
      ...entriesOf("skills", roots.skills, skillStats),
    ];
  };

  return {
    peek(cwd) {
      return state.get(cwd)?.entries ?? [];
    },
    due(cwd) {
      const known = state.get(cwd);
      if (known?.pending) return false;
      return known === undefined || now() - known.at >= intervalMs;
    },
    refresh(cwd) {
      const known = state.get(cwd);
      if (known?.pending) return known.pending;
      const before = JSON.stringify(known?.entries ?? []);
      const settle = (entries) => {
        state.set(cwd, { entries, at: now(), pending: null });
        return JSON.stringify(entries) !== before;
      };
      const pending = build(cwd).then(settle, () => settle(known?.entries ?? []));
      state.set(cwd, { entries: known?.entries ?? [], at: known?.at ?? 0, pending });
      return pending;
    },
  };
}
