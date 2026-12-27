const ELLIPSIS = "…";
const MAX_PATH = 44;
const TIP_LINES = 12;

const MAX_VALUE = 24;
const TEMP = /^\/(?:private\/)?(?:tmp|var\/folders\/[^/]+\/[^/]+\/T)(?=\/|$)/;
const EXTENSION = /\.[A-Za-z0-9]{1,8}$/;
const ASSIGN = /^([A-Za-z_][A-Za-z0-9_]*)=("[^"]*"|'[^']*'|[^\s;]*)(;\s*|\s+|$)/;
const ASSIGN_ONLY =
  /^\s*(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|(?!["'])[^\s;]*)(?:(?:\s*;\s*|\s+)[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|(?!["'])[^\s;]*))*(?:\s*;)?\s*$/;
const PATH_TOKEN = /(^|[\s='"(<>])((?:~|\/)[^\s'"`;|&<>()]*)/g;
const VARIABLE = /^\$(?:\{([A-Za-z_][A-Za-z0-9_]*)\}|([A-Za-z_][A-Za-z0-9_]*))(?=\/|$)/;

export function oneLine(text) {
  return String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

export function relativeTo(path, cwd) {
  if (typeof cwd !== "string") return path;
  const base = cwd.replace(/\/+$/, "");
  if (base === "") return path;
  if (path === base) return ".";
  if (path.startsWith(`${base}/`)) return path.slice(base.length + 1);
  return path;
}

function underHome(path, home) {
  if (typeof home !== "string") return path;
  const base = home.replace(/\/+$/, "");
  if (base === "") return path;
  if (path === base) return "~";
  if (path.startsWith(`${base}/`)) return `~${path.slice(base.length)}`;
  return path;
}

function underTemp(path) {
  return path.replace(TEMP, "tmp");
}

function displayPath(path, where) {
  const local = relativeTo(path, where.cwd);
  if (local !== path) return local;
  const homed = underHome(path, where.home);
  if (homed !== path) return homed;
  return underTemp(path);
}

function trimName(text, max) {
  if (text.length <= max) return text;
  const room = max - 1;
  const extension = text.match(EXTENSION)?.[0] ?? "";
  const tail = Math.max(extension.length + 3, Math.floor(room / 3));
  return `${text.slice(0, room - tail)}${ELLIPSIS}${text.slice(text.length - tail)}`;
}

function tailFit(dirs, name, room) {
  let tail = name;
  for (let at = dirs.length - 1; at >= 0; at -= 1) {
    const next = `${dirs[at]}/${tail}`;
    if (next.length > room) break;
    tail = next;
  }
  return tail;
}

export function middleEllipsis(path, max = MAX_PATH) {
  if (path.length <= max) return path;
  const parts = path.split("/");
  const name = parts[parts.length - 1];
  const absolute = parts[0] === "";
  const lead = absolute ? `/${parts[1]}` : parts[0];
  const dirs = parts.slice(absolute ? 2 : 1, -1);
  if (dirs.length === 0) return trimName(path, max);
  const kept = `${lead}/${ELLIPSIS}/${tailFit(dirs, name, max - lead.length - 3)}`;
  if (kept.length <= max) return kept;
  const bare = `${ELLIPSIS}/${tailFit(dirs, name, max - 2)}`;
  if (bare.length <= max) return bare;
  return `${ELLIPSIS}/${trimName(name, max - 2)}`;
}

export function shortPath(path, where = {}, max = MAX_PATH) {
  if (typeof path !== "string" || path === "") return "";
  return middleEllipsis(displayPath(path, where), max);
}

function lastSegment(path) {
  return path.slice(path.lastIndexOf("/") + 1);
}

function shortValue(raw, where) {
  const quote = /^["']/.test(raw) ? raw[0] : "";
  const value = quote === "" ? raw : raw.slice(1, -1);
  let shown = value;
  if (/^(?:\/|~)/.test(value)) {
    shown = displayPath(value, where);
    if (shown.length > MAX_VALUE && lastSegment(shown) !== "")
      shown = `${ELLIPSIS}/${lastSegment(shown)}`;
  }
  return `${quote}${trimName(shown, MAX_VALUE)}${quote}`;
}

function shortAssignments(line, where) {
  let rest = line;
  let out = "";
  for (;;) {
    const match = ASSIGN.exec(rest);
    if (match === null) return out + rest;
    out += `${match[1]}=${shortValue(match[2], where)}${match[3]}`;
    rest = rest.slice(match[0].length);
  }
}

function shortTokens(text, where) {
  return text.replace(PATH_TOKEN, (_all, lead, path) => `${lead}${shortPath(path, where)}`);
}

export function shortLine(line, where = {}) {
  return shortTokens(shortAssignments(oneLine(line), where), where);
}

function meaningful(line) {
  const text = line.trim();
  return text !== "" && !text.startsWith("#") && !ASSIGN_ONLY.test(text);
}

function filled(command) {
  return String(command ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => line.trim() !== "");
}

export function commandView(command, where = {}) {
  const lines = filled(command);
  if (lines.length === 0) return { text: "", more: 0 };
  const shown = lines.find(meaningful) ?? lines[0];
  return { text: shortLine(shown, where), more: lines.length - 1 };
}

export function tipText(command, limit = TIP_LINES) {
  const lines = filled(command);
  if (lines.length <= limit) return lines.join("\n");
  return `${lines.slice(0, limit).join("\n")}\n${ELLIPSIS}`;
}

export function assignmentsOf(commands) {
  const vars = new Map();
  for (const entry of [...commands].reverse()) {
    const first = filled(entry.command)[0] ?? "";
    let rest = oneLine(first);
    for (;;) {
      const match = ASSIGN.exec(rest);
      if (match === null) break;
      vars.set(match[1], match[2].replace(/^(["'])(.*)\1$/, "$2"));
      rest = rest.slice(match[0].length);
    }
  }
  return vars;
}

export function expandVariable(path, vars) {
  if (typeof path !== "string") return path;
  const match = VARIABLE.exec(path);
  if (match === null) return path;
  const value = vars.get(match[1] ?? match[2]);
  if (value === undefined) return path;
  return `${value}${path.slice(match[0].length)}`;
}

export function pathParts(label) {
  const at = label.lastIndexOf("/");
  return { dir: label.slice(0, at + 1), name: label.slice(at + 1) };
}
