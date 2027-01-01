import { harnessOfPane } from "../../../shared/lib/harness/harness.js";
import { nameOf, transcriptSession } from "../../../shared/lib/sessions/chat-names.js";
import { SOURCES, harnessField, identityKey } from "../../../shared/lib/sessions/claude-tabs.js";
import { tailRef } from "../../../shared/store/tail-store.js";
import { faceKey, sessionWithFace } from "./face.js";
import { readerOf } from "./reader/reader.registry.js";
import { askMatch, onlyOne } from "./ask-match.js";
import { drivable } from "./batch-fit.js";
import { isFilePrompt, showsContent } from "./file-match.js";
import { collapse, compact, visibleText } from "./prompt.js";
import { settlingAsk, typedAsk } from "./typed-ask.js";
import { unbracketMentions } from "./mentions.js";

const TERMINAL_CHAT = "term:";
export const PENDING_TTL_MS = 600000;
export const MAX_PENDING = 20;
const MAX_PROMPTS = 60;
export const ECHO_SLACK_MS = 3000;
export const META_BYTES = 200000;
export const META_EVERY_MS = 15000;

export const REASONS = Object.freeze({
  notClaude: "Claude is not running in this terminal any more, so messages would go to the shell",
  readOnly: "Herdr is read-only, so messages cannot be sent to the terminal",
  noHc: "hc is not installed, so messages cannot be sent to the terminal",
  noTerminal: "This tab has no terminal to send to",
});

export const notRunning = (name) =>
  `${name} is not running in this terminal any more, so messages would go to the shell`;

const MODEL_LINE = /"model"\s*:\s*"([^"]+)"/g;
const MODE_LINE = /"permissionMode"\s*:\s*"([^"]+)"/g;
const BRANCH_LINE = /"gitBranch"\s*:\s*"([^"]+)"/g;
const EFFORT_LINE = /"effort(?:Level)?"\s*:\s*"(low|medium|high|xhigh|max)"/g;
const SYNTHETIC = "<synthetic>";

export function terminalChatId(address) {
  return `${TERMINAL_CHAT}${address}`;
}

function terminalPanes(panes, tab) {
  return panes.filter((pane) => pane.tab === tab && pane.terminal && pane.mod === undefined);
}

export function isClaudePane(pane) {
  return pane?.program?.key === "claude";
}

export function paneOf(panes, tab, files) {
  const candidates = terminalPanes(panes, tab);
  const sessions = candidates.filter((pane) => harnessOfPane(pane) !== null);
  const live = sessions.find((pane) => files.has(pane.terminal)) ?? sessions[0];
  if (live) return live;
  return candidates.find((pane) => files.has(pane.terminal)) ?? candidates[0] ?? null;
}

export function sessionOfTab(tab, panes, files) {
  const pane = paneOf(panes, tab, files);
  if (pane === null) return null;
  return transcriptSession(files.get(pane.terminal)?.transcript);
}

const namedEntries = (entries) => Object.fromEntries(entries.filter(([, name]) => name !== null));

export function namesByTab({ names, tabs, panes, files }) {
  if (Object.keys(names).length === 0) return {};
  return namedEntries(
    tabs.map((tab) => [tab.id, nameOf(names, sessionOfTab(tab.id, panes, files))])
  );
}

export function namesByTerminal({ names, files }) {
  if (Object.keys(names).length === 0) return {};
  return namedEntries(
    [...files].map(([address, file]) => [
      address,
      nameOf(names, transcriptSession(file.transcript)),
    ])
  );
}

const PROJECT_PATH = /\/\.claude\/projects\/([A-Za-z0-9-]+)\/[^/]+$/;

export function projectOf(transcript) {
  return PROJECT_PATH.exec(transcript ?? "")?.[1] ?? null;
}

export function referenceOf(file, address, title, home) {
  if (!file) return null;
  return tailRef(
    {
      kind: "lead",
      key: address,
      title,
      terminal: address,
      transcript: file.transcript,
      cwd: file.cwd,
      ...harnessField(file.harness),
    },
    home
  );
}

export function reasonOf({
  readOnly,
  available,
  address,
  live = true,
  name = null,
  starting = null,
}) {
  if (address === null || address === undefined) return REASONS.noTerminal;
  if (readOnly === true) return REASONS.readOnly;
  if (available !== true) return REASONS.noHc;
  if (live === true) return null;
  if (name === null) return REASONS.notClaude;
  return starting ?? notRunning(name);
}

function lastMatch(text, pattern) {
  let found = null;
  for (const match of text.matchAll(pattern)) found = match[1];
  return found;
}

export function sessionMetaOf(text) {
  const source = String(text ?? "");
  let model = null;
  for (const match of source.matchAll(MODEL_LINE)) {
    if (match[1] !== SYNTHETIC) model = match[1];
  }
  return {
    model,
    mode: lastMatch(source, MODE_LINE),
    branch: lastMatch(source, BRANCH_LINE),
    effort: lastMatch(source, EFFORT_LINE),
  };
}

export function mergeSession(previous, found) {
  return {
    model: found.model ?? previous?.model ?? null,
    mode: found.mode ?? previous?.mode ?? null,
    branch: found.branch ?? previous?.branch ?? null,
    effort: found.effort ?? previous?.effort ?? null,
  };
}

export function metaDue(entry, now) {
  if (!entry) return true;
  return now - entry.at >= META_EVERY_MS;
}

export function pendingEntry(args, id, at) {
  return {
    id,
    text: String(args.text ?? ""),
    images: args.images ?? [],
    files: args.files ?? [],
    at,
  };
}

export function addPending(list, entry) {
  return [...list, entry].slice(-MAX_PENDING);
}

export function removePending(list, id) {
  return list.filter((entry) => entry.id !== id);
}

export function retextPending(list, id, text) {
  return list.map((entry) => (entry.id === id ? { ...entry, text } : entry));
}

const flagged = (list, id, flag) =>
  list.map((entry) => (entry.id === id ? { ...entry, [flag]: true } : entry));

export function unsentPending(list, id) {
  return flagged(list, id, "unsent");
}

export function uncheckedPending(list, id) {
  return flagged(list, id, "unconfirmed");
}

const doubted = (entry) => entry.unsent === true || entry.unconfirmed === true;

function normal(text) {
  return String(text ?? "").trim();
}

function commandText(item) {
  return normal(`/${item.name} ${item.args ?? ""}`);
}

const said = (text) => unbracketMentions(normal(text));

const ECHO_BY_TYPE = {
  user: (entry, item) =>
    said(item.text) === said(entry.text) ||
    (said(entry.text) !== "" && said(item.text).startsWith(said(entry.text))),
  shell: (entry, item) => normal(entry.text) === `!${normal(item.command)}`,
  command: (entry, item) => normal(entry.text) === commandText(item),
};

export function echoes(entry, item) {
  if (item.at < entry.at - ECHO_SLACK_MS) return false;
  const match = ECHO_BY_TYPE[item.type];
  if (!match) return false;
  return match(entry, item);
}

const itemKey = (item, index) => item.id ?? `#${index}`;

const superseded = (list, entry, index) =>
  doubted(entry) && list.slice(index + 1).some((later) => said(later.text) === said(entry.text));

const answers = (entry, item) => {
  if (!echoes(entry, item)) return false;
  return !doubted(entry) || item.type !== "user" || said(item.text) === said(entry.text);
};

const unsentCount = (pending) =>
  pending.filter((entry) => doubted(entry) && entry.echo === undefined).length;

export function settle(list, items, now) {
  const used = new Set(list.filter((entry) => entry.echo !== undefined).map((entry) => entry.echo));
  return list.flatMap((entry, index) => {
    if (entry.queued) return [entry];
    if ((!entry.back && now - entry.at >= PENDING_TTL_MS) || superseded(list, entry, index))
      return [];
    if (entry.echo !== undefined) return [entry];
    const at = items.findIndex(
      (item, index) => !used.has(itemKey(item, index)) && answers(entry, item)
    );
    if (at === -1) return [entry];
    const echo = itemKey(items[at], at);
    used.add(echo);
    return [{ ...entry, echo }];
  });
}

const PENDING_CACHE_MAX = 64;
const pendingCache = new Map();

function attachedOf(entry) {
  if (entry.queued) return [...(entry.images ?? []), ...(entry.files ?? [])];
  return entry.back ? entry.images : [];
}

export function pendingItem(entry) {
  const key = `${entry.id}|${entry.at}|${entry.unsent === true}|${entry.unconfirmed === true}|${entry.queued === true}|${entry.paused === true}|${entry.why}|${entry.files?.join("\n")}|${entry.first === true}|${entry.back === true}|${entry.images?.join("\n")}|${entry.text}`;
  const cached = pendingCache.get(key);
  if (cached !== undefined) return cached;
  const item = {
    type: "user",
    id: `pending:${entry.id}`,
    text: entry.text,
    images: [],
    files: [],
    at: entry.at,
    pending: true,
    ...(entry.unsent && { unsent: true }),
    ...(entry.unconfirmed && { unconfirmed: true }),
    ...(entry.queued && { queued: true }),
    ...(entry.paused && { paused: true }),
    ...(entry.why && { why: entry.why }),
    ...(entry.first && { first: true }),
    ...(attachedOf(entry).length > 0 && { attached: attachedOf(entry) }),
  };
  if (pendingCache.size >= PENDING_CACHE_MAX) pendingCache.delete(pendingCache.keys().next().value);
  pendingCache.set(key, item);
  return item;
}

const timed = (item) => typeof item.at === "number";

function slotFor(items, at) {
  let last = -1;
  items.forEach((item, index) => {
    if (timed(item) && item.at <= at) last = index;
  });
  let slot = last + 1;
  while (slot < items.length && !timed(items[slot])) slot += 1;
  return slot;
}

const ownCache = new WeakMap();

function ownOf(item) {
  const cached = ownCache.get(item);
  if (cached !== undefined) return cached;
  const own = { ...item, own: true };
  ownCache.set(item, own);
  return own;
}

function markOwn(items, settled) {
  const own = new Set(
    settled.filter((entry) => entry.echo !== undefined).map((entry) => entry.echo)
  );
  if (own.size === 0) return items;
  return items.map((item, index) => {
    if (item.type !== "user" || !own.has(itemKey(item, index))) return item;
    return ownOf(item);
  });
}

export function mergePending(items, list, now = Date.now()) {
  const settled = settle(list, items, now);
  const rest = settled.filter((entry) => entry.echo === undefined);
  const shown = markOwn(items, settled);
  if (rest.length === 0) return shown;
  const merged = [...shown];
  const sent = rest.filter((entry) => !entry.queued);
  for (const entry of sent.sort((a, b) => a.at - b.at))
    merged.splice(slotFor(merged, entry.at), 0, pendingItem(entry));
  return [...merged, ...rest.filter((entry) => entry.queued).map(pendingItem)];
}

export function promptsOf(items) {
  const seen = new Set();
  const prompts = [];
  for (let index = items.length - 1; index >= 0 && prompts.length < MAX_PROMPTS; index -= 1) {
    const item = items[index];
    if (item.type !== "user" || item.pending === true) continue;
    const text = normal(item.text);
    if (text === "" || seen.has(text)) continue;
    seen.add(text);
    prompts.push(text);
  }
  return prompts;
}

export function workingOf({ status, since, activity }) {
  if (status !== "working") return null;
  const running = activity?.running ?? null;
  return { verb: null, since: running?.since ?? since ?? null, tool: running?.tool ?? null };
}

const STATE_BY_STATUS = { working: "working", blocked: "blocked" };

export function terminalMeta({ status, since, activity, session }) {
  return {
    state: STATE_BY_STATUS[status] ?? "idle",
    model: session?.model ?? null,
    modelName: session?.modelName ?? null,
    effort: session?.effort ?? null,
    mode: session?.mode ?? null,
    working: workingOf({ status, since, activity }),
    ...harnessField(session?.harness),
  };
}

/** @public */
export function crumbOf({ project, branch }) {
  return { project: project ?? "", branch: branch ?? null };
}

function startOf({ ref, identity, scanned }) {
  if (ref !== null) return null;
  const unrecorded = Boolean(identity.harness) && identity.source === SOURCES.program;
  if (identity.session !== null || identity.source === SOURCES.intent || unrecorded) return "fresh";
  if (!scanned) return "waiting";
  return "unidentified";
}

export function terminalView({
  identity,
  chip,
  panes,
  files,
  home,
  projects,
  branch,
  pending,
  sessions,
  since,
  screens = new Map(),
  states = new Map(),
  scanned = false,
}) {
  if (
    identity === null ||
    identity === undefined ||
    chip === null ||
    chip === undefined ||
    chip.kind === "chat"
  )
    return null;
  const pane = panes.find((candidate) => candidate.terminal === identity.address);
  if (pane === undefined) return null;
  const address = identity.address;
  const file = files.get(address) ?? null;
  const cwd = file?.cwd ?? identity.cwd ?? pane.cwd ?? null;
  const guest = harnessField(identity.harness);
  const faced = sessionWithFace(
    sessions.get(file?.transcript ?? "") ?? null,
    sessions.get(faceKey(address)) ?? null
  );
  const session = guest.harness ? { ...faced, ...guest } : faced;
  const ref = referenceOf(file, address, chip.title, home);
  const start = startOf({ ref, identity, scanned });
  return {
    address,
    chat: terminalChatId(address),
    ref,
    identity,
    start,
    project: projectOf(file?.transcript),
    sessionId: ref === null ? null : ref.key.replace(/^lead:/, ""),
    unidentified: start === "unidentified",
    cwd,
    pane: pane.pane,
    crumb: crumbOf({ project: projects(cwd), branch: session?.branch ?? branch ?? null }),
    pending: pending.get(address) ?? [],
    status: chip.status,
    since: since ?? null,
    session,
    ...guest,
    prompt: screens.get(address) ?? null,
    screen: states.get(address) ?? null,
  };
}

const TOOL_TITLES = { Bash: "Bash wants to run:" };
const LATEST_TITLE = "Latest tool call:";
export const READING_TEXT = "Reading Claude's question…";
export const MISMATCH_TEXT = "The question on screen does not match Claude's request";
const PARTIAL_TEXT = "Part of this is not shown here. Answer it in the terminal.";
const DETAIL_LINES = 40;
const SPACING_FLAG = "Spacing inside lines may differ from the terminal";
const FLAGS = {
  Bash: [
    ["run_in_background", "Runs in the background"],
    ["dangerouslyDisableSandbox", "Sandbox is off"],
  ],
  Edit: [["replace_all", "Replaces every match"]],
};

function runningTools(items) {
  return items.filter((item) => item.type === "tool" && item.running === true);
}

function runningTool(items) {
  return runningTools(items).at(-1) ?? null;
}

function moreLines(count) {
  return `… ${count} more ${count === 1 ? "line" : "lines"}`;
}

function linesOf(text, mark) {
  if (typeof text !== "string" || text === "") return { lines: [], dropped: 0 };
  const all = text.replace(/\n$/, "").split("\n");
  const shown = all.slice(0, DETAIL_LINES).map((line) => `${mark} ${line}`);
  const dropped = Math.max(0, all.length - DETAIL_LINES);
  return { lines: dropped > 0 ? [...shown, moreLines(dropped)] : shown, dropped };
}

function fileDetail(item) {
  const input = item.input ?? {};
  const parts =
    item.name === "Edit"
      ? [linesOf(input.old_string, "-"), linesOf(input.new_string, "+")]
      : [linesOf(input.content, "+")];
  return {
    text: [input.file_path, ...parts.flatMap((part) => part.lines)].join("\n"),
    dropped: parts.reduce((sum, part) => sum + part.dropped, 0),
  };
}

function richDetail(item) {
  const input = item.input ?? {};
  if (item.name === "AskUserQuestion")
    return { text: input.questions?.[0]?.question ?? null, dropped: 0 };
  if (item.name === "Edit" || item.name === "Write") return fileDetail(item);
  return { text: null, dropped: 0 };
}

function detailOf(item, running) {
  const input = item?.input ?? {};
  const rich = item === null || item === undefined ? { text: null, dropped: 0 } : richDetail(item);
  const text =
    rich.text ??
    input.command ??
    input.file_path ??
    input.url ??
    item?.summary ??
    running?.summary ??
    null;
  return { text, partial: rich.dropped > 0 || item?.cut === true };
}

function flagsOf(item) {
  if (item === null || item === undefined) return [];
  return (FLAGS[item.name] ?? [])
    .filter(([field]) => item.input?.[field] === true)
    .map(([, label]) => label);
}

function spacingFlags(prompt, item) {
  if (item === null || !isFilePrompt(prompt)) return [];
  return showsContent(prompt, item.input)?.exact === false ? [SPACING_FLAG] : [];
}

function samePath(shown, path, guarded) {
  if (typeof path !== "string" || shown === "") return false;
  if (path === shown) return true;
  if (guarded || shown.startsWith("/")) return false;
  return path.endsWith(`/${shown}`);
}

const trimmedLines = (text) =>
  String(text ?? "")
    .split("\n")
    .map((line) => line.replace(/\s+$/, ""))
    .join("\n")
    .trim();

const lineCount = (text) => trimmedLines(text).split("\n").length;

function permissionMatchers(prompt, guarded) {
  if (prompt.tool !== "Bash")
    return {
      exact: () => false,
      strict: (item) =>
        item.name === prompt.tool &&
        samePath(prompt.subject, item.input?.file_path, guarded) &&
        (!isFilePrompt(prompt) || showsContent(prompt, item.input)),
      loose: () => false,
    };
  const bash = (item) => item.name === "Bash" && typeof item.input?.command === "string";
  return {
    exact: (item) => bash(item) && trimmedLines(item.input.command) === trimmedLines(prompt.detail),
    strict: (item) =>
      !guarded && bash(item) && collapse(item.input.command) === collapse(prompt.detail),
    loose: (item) =>
      !guarded &&
      bash(item) &&
      lineCount(prompt.detail) > lineCount(item.input.command) &&
      compact(item.input.command) === compact(prompt.detail),
  };
}

export function pendingFor(prompt, items) {
  if (
    prompt === null ||
    prompt === undefined ||
    prompt.answerable !== true ||
    prompt.kind === "confirm"
  )
    return null;
  const running = runningTools(items);
  if (prompt.kind === "batch" || prompt.kind === "question") return askMatch(prompt, running);
  const guarded = items.some((item) => item.type === "agent" && item.running === true);
  const { exact, strict, loose } = permissionMatchers(prompt, guarded);
  for (const test of [exact, strict]) {
    const found = running.filter(test);
    if (found.length > 0) return onlyOne(found);
  }
  const near = running.filter(loose);
  if (near.length === 1) return near[0];
  return null;
}

function hashOf(text) {
  let hash = 5381;
  for (let at = 0; at < text.length; at += 1) hash = ((hash * 33) ^ text.charCodeAt(at)) >>> 0;
  return hash.toString(36);
}

function askTitle({ tool, prompt, matched, shown }) {
  if (prompt?.kind === "confirm") return prompt.title;
  if (prompt?.kind === "question" || prompt?.kind === "batch") return "Claude needs your answer";
  if (tool === null) return "Claude needs your answer";
  if (matched) return TOOL_TITLES[tool] ?? `${tool} needs your OK:`;
  if (shown) return LATEST_TITLE;
  return `${tool} needs your OK:`;
}

function textOf({ reason, choices, partial, mismatch = false }) {
  if (reason !== null) return reason;
  if (choices) return "Pick an answer, or answer in the terminal.";
  if (mismatch) return MISMATCH_TEXT;
  if (partial) return PARTIAL_TEXT;
  return "Answer it in the terminal.";
}

function confirmAsk(key, shown, reason) {
  const choices = shown.answerable === true && reason === null;
  const text = choices
    ? "Pick an answer, or answer in the terminal."
    : (reason ?? "Answer it in the terminal.");
  return {
    kind: "terminal",
    id: `terminal-ask:${key}:${hashOf(shown.key)}`,
    title: shown.title,
    text,
    tool: null,
    detail: visibleText(shown.detail),
    flags: [],
    prompt: shown,
    choices,
    defaultToNo: true,
  };
}

const BATCH_TITLE_TEXT = "Claude needs your answer";
const BATCH_CHOICE_TEXT = "Pick your answers, then submit, or answer in the terminal.";
const BATCH_UNFIT_TEXT = "This form cannot be answered from the card, answer it in the terminal.";

function batchAsk(key, shown, item, reason) {
  const unfit = item !== null && reason === null && !drivable(item.input?.questions);
  const choices = item !== null && reason === null && !unfit;
  const mismatch = item === null && reason === null && shown.answerable === true;
  const base = {
    kind: "terminal",
    id: `terminal-ask:${key}:${hashOf(shown.key)}`,
    title: BATCH_TITLE_TEXT,
    tool: "AskUserQuestion",
    flags: [],
    prompt: shown,
    choices,
    mismatch,
  };
  if (!choices)
    return {
      ...base,
      text: unfit ? BATCH_UNFIT_TEXT : textOf({ reason, choices, partial: false, mismatch }),
      detail: visibleText(shown.question),
    };
  return {
    ...base,
    batch: true,
    text: BATCH_CHOICE_TEXT,
    detail: null,
    input: { questions: item.input.questions },
  };
}

function screenFileAsk(key, shown, reason) {
  return {
    kind: "terminal",
    id: `terminal-ask:${key}:${hashOf(shown.key)}`,
    title: askTitle({ tool: shown.tool, prompt: shown, matched: false, shown: false }),
    text: textOf({ reason, choices: false, partial: false }),
    tool: shown.tool,
    detail: visibleText(`${shown.subject}\n${shown.detail}`),
    flags: [],
    prompt: shown,
    choices: false,
    mismatch: false,
  };
}

export function terminalAsk(key, activity, items = [], prompt = null, reason = null) {
  const running = activity?.running ?? null;
  const shown = prompt ?? null;
  if (shown?.kind === "confirm") return confirmAsk(key, shown, reason);
  const matched = pendingFor(shown, items);
  if (shown?.kind === "batch") return batchAsk(key, shown, matched, reason);
  if (matched === null && isFilePrompt(shown)) return screenFileAsk(key, shown, reason);
  const item = matched ?? runningTool(items);
  const tool = running?.tool ?? item?.name ?? null;
  const { text: found, partial } = detailOf(item, running);
  let asked = null;
  if (shown?.kind === "question") asked = shown.question;
  let detail = found ?? asked;
  if (matched === null && asked) detail = asked;
  const mismatch =
    shown?.kind === "question" && matched === null && reason === null && shown.answerable === true;
  const choices = matched !== null && reason === null && !partial;
  const id = shown === null ? `terminal-ask:${key}` : `terminal-ask:${key}:${hashOf(shown.key)}`;
  const title = askTitle({
    tool,
    prompt: shown,
    matched: matched !== null,
    shown: detail !== null,
  });
  return {
    kind: "terminal",
    id,
    title,
    text: textOf({ reason, choices, partial: partial && matched !== null, mismatch }),
    tool,
    detail: detail === null ? null : visibleText(detail),
    flags: [...flagsOf(item), ...spacingFlags(shown, matched)],
    prompt: shown,
    choices,
    mismatch,
  };
}

const CALL_FIELDS = ["CommandLine", "Path", "command", "file_path", "url"];
const CALL_TYPES = new Set(["tool", "agent"]);

function callText(item) {
  const found = [...CALL_FIELDS.map((field) => item.input?.[field]), item.summary, item.name].find(
    (value) => typeof value === "string" && value !== ""
  );
  const lines = found.replace(/\n$/, "").split("\n");
  const dropped = lines.length - DETAIL_LINES;
  const shown = dropped > 0 ? [...lines.slice(0, DETAIL_LINES), moreLines(dropped)] : lines;
  return visibleText(shown.join("\n"));
}

export function latestCallAsk(name, items) {
  const item = items.findLast((entry) => CALL_TYPES.has(entry.type));
  if (item?.type !== "tool" || item.running !== true) return null;
  return {
    kind: "terminal",
    id: `latest-call:${item.id}`,
    title: LATEST_TITLE,
    text: `Answer it in the ${name} terminal`,
    detail: callText(item),
    choices: false,
  };
}

const REPORT_LIMIT = 64 * 1024;

export function mismatchReport(prompt, items) {
  const { raw, ...parsed } = prompt;
  const asked = items
    .filter((item) => item.type === "tool" && item.running === true)
    .filter((item) => item.name === "AskUserQuestion")
    .map((item) => ({ name: item.name, input: { questions: item.input?.questions ?? null } }));
  return [
    "screen:",
    raw,
    "parsed:",
    JSON.stringify(parsed, null, 2),
    "running tools:",
    JSON.stringify(asked, null, 2),
  ]
    .join("\n")
    .slice(0, REPORT_LIMIT);
}

export function readingAsk(card) {
  return { ...card, text: READING_TEXT, reading: true, mismatch: false };
}

export function screenAsk(harness, key, shown) {
  const id = `terminal-ask:${key}:${hashOf(shown.prompt.key)}`;
  return settlingAsk(shown.held, { ...typedAsk(harness, shown), id });
}

export function dialogAsk(key, dialog, harness) {
  return {
    kind: "terminal",
    id: `terminal-dialog:${key}:${dialog.title}`,
    title: dialog.title,
    text: readerOf(harness).copy.dialog(dialog),
    tool: null,
    detail: visibleText(dialog.rows.join("\n")),
    flags: [],
    prompt: null,
    choices: false,
    dialog: true,
  };
}

export function terminalKey(terminal, reason) {
  if (terminal === null) return null;
  return [
    terminal.address,
    terminal.ref?.key ?? null,
    terminal.ref?.transcript ?? null,
    terminal.cwd,
    terminal.start,
    identityKey(terminal.identity),
    terminal.crumb.project,
    terminal.crumb.branch,
    terminal.status,
    terminal.session?.model ?? null,
    terminal.session?.modelName ?? null,
    terminal.session?.mode ?? null,
    terminal.pending.filter((entry) => entry.echo === undefined).length,
    ...[unsentCount(terminal.pending)].filter((count) => count > 0),
    ...terminal.pending.flatMap((entry) => (entry.paused ? [entry.why ?? "paused"] : [])),
    terminal.session?.effort ?? null,
    terminal.prompt?.key ?? null,
    terminal.screen?.key ?? null,
    reason,
  ];
}
