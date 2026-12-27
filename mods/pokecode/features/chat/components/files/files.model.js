import { mentionedPaths } from "../../../composer/components/attach/attach.model.js";
import {
  MAX_SCAN_CHARS,
  isImageName,
  mentionTarget,
  proseLines,
  resolvePath,
} from "../images/images.model.js";
import { hasHiddenChars } from "../../../../shared/utils/file-names.js";
import { partsOf } from "../../utils/user-bubble.js";

export const FILE_CARD = Object.freeze({
  width: 184,
  height: 40,
  icon: 20,
  thumb: 32,
  gap: 6,
  shown: 6,
});
export const MAX_CARDS = 20;
export const MAX_BARE = 30;
const MAX_OUTPUT_LINES = 2000;
const MAX_PATH_CHARS = 1024;

const LINE_SUFFIX = /(?:#L(\d+)(?:-\d+)?|:(\d+)(?::\d+)?)$/;
const LEAD = /^[("'`[{<*]+/;
const TRAIL = /[.,;:)\]}'"`>!?*]+$/;
const QUOTED =
  /(?:(["`])([^\n"'`]{2,200}?)\1|(?<![^\s([{<])'([^\n"'`]{2,200}?)'(?![^\s.,;:!?)\]}>]))/g;
const MARKDOWN_LINK = /\[[^\]\n]{0,200}\]\(([^)\s]{1,1024})\)/g;
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const VERSION = /^v?\d+(?:\.\d+)+$/;
const NAME_EXT = /^[\w.-]+\.[A-Za-z0-9]*[A-Za-z][A-Za-z0-9]*$/;
const PATH_LIKE = /\/|\.[A-Za-z0-9]{1,10}$/;
const LETTER = /[A-Za-z]/;
const FOUND_HEADER = /^(?:Found \d+ files?|No files found)/i;
const SOURCES_WITH_GREY = new Set(["files", "toolInput"]);
const CONTENT_LINE = /^(.+?):(\d+):/;
const COUNT_LINE = /^(.+?):(\d+)$/;
const SOURCES_HIDDEN_UNTIL_FOUND = new Set(["bare", "toolOutput", "reply"]);
const FILE_INPUT = Object.freeze({
  Read: "file_path",
  Write: "file_path",
  Edit: "file_path",
  MultiEdit: "file_path",
  NotebookRead: "notebook_path",
  NotebookEdit: "notebook_path",
});
const LIST_TOOLS = new Set(["Glob", "Grep"]);
const MATCH_MODES = new Set(["content", "count"]);

function splitLine(text) {
  const found = LINE_SUFFIX.exec(text);
  if (found === null) return { text, line: null };
  const line = Number(found[1] ?? found[2]);
  if (!Number.isInteger(line) || line < 1) return { text, line: null };
  return { text: text.slice(0, found.index), line };
}

function ref(path, source, extra = {}) {
  return { path, alts: [], raw: null, line: null, folder: false, source, ...extra };
}

function resolved(raw, ctx) {
  const path = resolvePath(raw, ctx);
  if (path === null || path.length > MAX_PATH_CHARS || hasHiddenChars(path)) return null;
  return path;
}

function located(text, ctx) {
  const { text: bare, line } = splitLine(text);
  if (bare === "") return null;
  const path = resolved(bare, ctx);
  if (path === null) return null;
  return { path, line };
}

function mentionRef(entry, ctx, relayed) {
  const primary = located(mentionTarget(entry.path, ctx.cwd), ctx);
  if (primary === null) return null;
  const whole =
    entry.whole === entry.path ? null : located(mentionTarget(entry.whole, ctx.cwd), ctx);
  const alts = whole === null || whole.path === primary.path ? [] : [whole.path];
  return ref(primary.path, "mention", {
    raw: entry.raw,
    alts,
    line: primary.line,
    pathLike: PATH_LIKE.test(entry.raw),
    relayed,
  });
}

function acceptable(token) {
  if (token === "" || token.length > 300 || !LETTER.test(token)) return false;
  if (token.includes("@") || VERSION.test(token) || /^www\./i.test(token)) return false;
  if (token.startsWith("file://")) return true;
  if (SCHEME.test(token) || token.includes("://")) return false;
  if (/^\/+$/.test(token)) return false;
  if (token.startsWith("/") || token.startsWith("~/") || token.includes("/")) return true;
  return NAME_EXT.test(token);
}

function cleaned(token) {
  return token.replace(LEAD, "").replace(TRAIL, "");
}

function blanked(text, spans) {
  let out = "";
  let at = 0;
  for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
    if (to <= at) continue;
    const start = Math.max(from, at);
    out += `${text.slice(at, start)}${" ".repeat(to - start)}`;
    at = to;
  }
  return `${out}${text.slice(at)}`;
}

function linkTargets(prose) {
  const found = [];
  const spans = [];
  for (const match of prose.matchAll(MARKDOWN_LINK)) {
    const target = match[1];
    spans.push([match.index, match.index + match[0].length]);
    if (!SCHEME.test(target) || target.startsWith("file://"))
      found.push({ at: match.index, raw: target });
  }
  return { found, spans };
}

export function bareCandidates(text, skip = [], { links = false, accept = acceptable } = {}) {
  let prose = proseLines(blanked(String(text ?? "").slice(0, MAX_SCAN_CHARS), skip));
  const found = [];
  if (links) {
    const targets = linkTargets(prose);
    found.push(...targets.found);
    prose = blanked(prose, targets.spans);
  }
  const spans = [];
  for (const match of prose.matchAll(QUOTED)) {
    const inner = match[2] ?? match[3];
    if (inner !== inner.trim() || !accept(inner)) continue;
    found.push({ at: match.index, raw: inner });
    spans.push([match.index, match.index + inner.length + 2]);
  }
  for (const { 0: token, index } of prose.matchAll(/\S+/g)) {
    if (!spans.some(([from, to]) => index >= from && index < to))
      found.push({ at: index, raw: cleaned(token) });
  }
  found.sort((a, b) => a.at - b.at);
  const seen = new Set();
  const kept = [];
  for (const { raw } of found) {
    if (kept.length >= MAX_BARE) break;
    if (seen.has(raw) || !accept(raw)) continue;
    seen.add(raw);
    kept.push(raw);
  }
  return kept;
}

function bareRef(raw, ctx, roots) {
  const primary = located(raw, ctx);
  if (primary === null) return null;
  const relative = !raw.startsWith("/") && !raw.startsWith("~") && !raw.startsWith("file://");
  const alts = [];
  if (relative && raw.includes("/") && typeof roots.explorer === "string") {
    const other = located(raw, { home: ctx.home, cwd: roots.explorer });
    if (other !== null && other.path !== primary.path) alts.push(other.path);
  }
  return ref(primary.path, "bare", { raw, alts, line: primary.line });
}

function proseOf(parts) {
  if (parts.blocks.length === 0) return parts.text;
  return parts.blocks
    .filter((block) => block.kind === "text")
    .map((block) => block.text)
    .join("\n");
}

function collect(candidates, claimed) {
  const refs = [];
  const seen = new Set();
  let extra = 0;
  for (const entry of candidates) {
    if (
      entry === null ||
      seen.has(entry.path) ||
      claimed.has(entry.path) ||
      isImageName(entry.path)
    )
      continue;
    seen.add(entry.path);
    if (refs.length < MAX_CARDS) refs.push(entry);
    else extra += 1;
  }
  return { refs, extra };
}

const replyAccepts = (token) => acceptable(token) && token.includes("/");

export function replyRefs(item, { home, cwd = null }) {
  if (item.open === true || typeof item.md !== "string" || item.md === "")
    return { refs: [], extra: 0 };
  const ctx = { home, cwd };
  const refs = bareCandidates(item.md, [], { links: true, accept: replyAccepts }).map((raw) => {
    const found = located(raw, ctx);
    return found === null ? null : ref(found.path, "reply", { raw, line: found.line });
  });
  return collect(refs, new Set());
}

export function userRefs(item, { home, cwd = null, roots = {}, claimed = new Set() }) {
  const ctx = { home, cwd };
  const parts = partsOf(item);
  const prose = proseOf(parts).slice(0, MAX_SCAN_CHARS);
  const mentioned = mentionedPaths(prose, cwd ?? "");
  const mentions = mentioned.map((entry) => mentionRef(entry, ctx, parts.via !== null));
  const attached = (Array.isArray(item.files) ? item.files : []).map((file) => {
    const found = located(file, ctx);
    return found === null ? null : ref(found.path, "files");
  });
  const skip = mentioned.flatMap((entry) => entry.starts.map((at) => [at, at + entry.raw.length]));
  const bare = bareCandidates(prose, skip).map((raw) => bareRef(raw, ctx, roots));
  return collect([...attached, ...mentions, ...bare], claimed);
}

function listedPath(line, mode) {
  const text = line.trim();
  if (text === "" || text.startsWith("(") || FOUND_HEADER.test(text) || text === "--") return null;
  if (!MATCH_MODES.has(mode)) return text;
  const found = (mode === "content" ? CONTENT_LINE : COUNT_LINE).exec(text);
  if (found === null) return null;
  return found[1];
}

function listedRefs(item, ctx) {
  if (typeof item.output !== "string" || item.output === "") return [];
  const mode =
    item.name === "Grep" ? (item.input?.output_mode ?? "files_with_matches") : "files_with_matches";
  const refs = [];
  for (const line of item.output.split("\n", MAX_OUTPUT_LINES)) {
    const path = listedPath(line, mode);
    if (path === null) continue;
    const target = resolved(path, ctx);
    if (target !== null) refs.push(ref(target, "toolOutput"));
  }
  return refs;
}

function inputRef(item, ctx) {
  const field = FILE_INPUT[item.name];
  if (field !== undefined) {
    const path = resolved(item.input?.[field], ctx);
    if (path === null || isImageName(path)) return [];
    return [ref(path, "toolInput")];
  }
  if (item.name !== "LS") return [];
  const path = resolved(item.input?.path, ctx);
  if (path === null) return [];
  return [ref(path, "toolInput", { folder: true })];
}

export function toolRefs(item, { home, cwd = null }) {
  const ctx = { home, cwd };
  let found = inputRef(item, ctx);
  if (LIST_TOOLS.has(item.name)) found = listedRefs(item, ctx);
  return collect(found, new Set());
}

export function refSignature(item, roots = {}) {
  const output = typeof item.output === "string" ? item.output.length : 0;
  const files = Array.isArray(item.files) ? item.files.length : 0;
  const named = item.input?.file_path ?? item.input?.notebook_path ?? item.input?.path;
  const input = typeof named === "string" ? named : "";
  const mdLength = typeof item.md === "string" ? item.md.length : 0;
  return `${item.type}|${item.text?.length ?? 0}|${mdLength}|${item.open === true}|${files}|${output}|${input}|${item.running === true}|${roots.explorer ?? ""}`;
}

export function parentLabel(path, { home, cwd }) {
  if (typeof path !== "string") return "";
  const dir = path.replace(/\/+$/, "").replace(/\/[^/]*$/, "");
  if (cwd && dir === cwd) return "";
  if (cwd && dir.startsWith(`${cwd}/`)) return dir.slice(cwd.length + 1);
  if (dir === home) return "~";
  if (dir.startsWith(`${home}/`)) return `~${dir.slice(home.length)}`;
  return dir === "" ? "/" : dir;
}

export function homeRelative(path, home) {
  if (path === home) return "~";
  if (path.startsWith(`${home}/`)) return `~${path.slice(home.length)}`;
  return path;
}

function shows(entry, state) {
  if (entry.relayed === true) return state === "file" || state === "folder";
  if (state === "missing")
    return (
      SOURCES_WITH_GREY.has(entry.source) || (entry.source === "mention" && entry.pathLike === true)
    );
  if (state === "pending") return !SOURCES_HIDDEN_UNTIL_FOUND.has(entry.source);
  return true;
}

export function fileCard(entry, found, { id, home, cwd = null }) {
  if (!shows(entry, found.state)) return null;
  const folder = found.state === "folder" || (entry.folder && found.state !== "file");
  let state = "ready";
  if (found.state === "missing" || found.state === "pending") state = found.state;
  return {
    id,
    path: found.path,
    name: found.path.replace(/\/+$/, "").split("/").pop(),
    parent: parentLabel(found.path, { home, cwd }),
    tip: homeRelative(found.path, home),
    kind: folder ? "folder" : "file",
    state,
    line: entry.line,
  };
}

export function cardsShown(cards, { open = false, extra = 0 } = {}) {
  if (open) return { shown: cards, more: 0 };
  const shown = cards.slice(0, FILE_CARD.shown);
  return { shown, more: cards.length - shown.length + extra };
}

export function withoutCardLines(text, raws) {
  const marks = [...new Set(raws)].filter(Boolean).sort((a, b) => b.length - a.length);
  if (marks.length === 0) return text;
  const kept = [];
  let dropped = false;
  for (const line of String(text).split("\n")) {
    let rest = line;
    for (const mark of marks) rest = rest.split(mark).join(" ");
    if (rest !== line && rest.trim() === "") dropped = true;
    else kept.push(line);
  }
  if (!dropped) return text;
  return kept.join("\n").replace(/^\n+|\n+$/g, "");
}
