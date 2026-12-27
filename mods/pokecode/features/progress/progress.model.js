import { uiPath } from "../../shared/assets/assets.js";

export const POINTER_VERSION = 1;
export const BUCKETS = Object.freeze(["done", "running", "pending", "waiting", "failed"]);
export const NOTES_MAX = 12;
const TEXT_MAX_CHARS = 262_144;
const LINE_MAX_CHARS = 2000;

export const STATUS_ICONS = Object.freeze({
  done: { kind: "image", path: uiPath("status", "done@half.png"), word: "done" },
  running: { kind: "image", path: uiPath("status", "running@half.png"), word: "running" },
  pending: { kind: "svg", path: uiPath("status", "pending.svg"), word: "not started" },
  waiting: { kind: "image", path: uiPath("status", "waiting@half.png"), word: "waiting" },
  failed: { kind: "image", path: uiPath("status", "failed@half.png"), word: "failed or lost" },
});

export const MESSAGES = Object.freeze({
  draft: "Plan draft — waiting for your approval",
  approvedPlan: "Plan approved — waiting for the checklist",
  claimedPlan: "The plan file says approved — waiting for the checklist",
  planMode: "Plan from plan mode",
  idle: "Nothing running.",
  noStatusTable: "This checklist has no Status table",
  waitingOn: (step) => `Waiting on ${step}.`,
  stepsDone: (done, total) => `${done} of ${total} steps done.`,
  tasksDone: (done, total) => `${done} of ${total} tasks done.`,
  approvedChat: (time) => `Approved in chat at ${time} — waiting for the checklist`,
});

const MARKS = Object.freeze([
  { mark: "✅", bucket: "done", word: "" },
  { mark: "🚢", bucket: "done", word: "shipped" },
  { mark: "🔄", bucket: "running", word: "" },
  { mark: "⬜", bucket: "pending", word: "" },
  { mark: "⏳", bucket: "waiting", word: "" },
  { mark: "🛠", bucket: "waiting", word: "your look" },
  { mark: "⏸", bucket: "waiting", word: "blocked" },
  { mark: "❌", bucket: "failed", word: "dropped" },
]);

const TASK_BUCKET = Object.freeze({ pending: "pending", running: "running", done: "done" });
const STATUS_WORDS = Object.freeze({
  todo: { bucket: "pending", word: "" },
  running: { bucket: "running", word: "" },
  done: { bucket: "done", word: "" },
  waiting: { bucket: "waiting", word: "" },
  failed: { bucket: "failed", word: "" },
  skipped: { bucket: "done", word: "skipped" },
  replaced: { bucket: "done", word: "replaced" },
  stopped: { bucket: "waiting", word: "stopped" },
  cancelled: { bucket: "done", word: "cancelled" },
});

const WORD_STATUS =
  /^(todo|running|done|waiting|failed|skipped|replaced|stopped|cancelled)\b(.*)$/i;
const WRAPPED = /^\((.*)\)$/;
const NOTE_LEAD = /^[\s:,;.—–-]+/;
const VARIATION = /[︎️]/g;
const FENCE = /^\s*```/;
const HEADING = /^(#{1,6})\s+(\S.*)?$/;
const CLOSING_MARKS = /(?<!#)#+$/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/;
const PLAN_LINK = /Technical plan:\s*\[[^\]]*\]\(([^)\s]+\.md)\)/i;
const SECTION_LINK = /^>\s*Technical plan:\s*\[[^\]]*\]\(([^)\s]+\.md)\)/i;
const TITLE_CUT = /\s+[—–]\s+|\s*\(/;
const STATUS_LINE = /^\**Status:\**\s*(.*)$/i;
const STEP_NUMBER = /^(\d+[a-z]?)[.)]\s+(.*)$/i;
const STEP_SECTION = /^(?:step-by-step|steps)\b/i;
const DRAFT_STATUS = /^draft/i;
const APPROVED_STATUS = /^approved(?![\w?])/i;
const UNSEEN_CHARS = /(?![\t\n])\p{Cc}|[\u061C\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu;
const PLAN_PATH = /^(.*\/(?:\.claude|\.agents\/state))\/plans\/([^/]+)\.md$/;
const CHECKLIST_PATH = /\/(?:\.claude\/|\.agents\/state\/)human-plan\/[^/]+\/CHECKLIST\.md$/;
const PLANS_FOLDER_PATH = /\/(?:\.claude|\.agents\/state)\/plans\/[^/]+\.md$/;
const KIT_PATH = /\/\.agents\/state\//;
const PROJECT_ROOT = /^(.*?)\/(?:\.claude|\.agents\/state)\//;

const isNumber = (header) => header === "#" || header === "no" || header === "no.";
const hasWord = (word) => (header) => header.includes(word);
const isExactly = (word) => (header) => header === word;
const isStatus = (header) => header === "status" || header === "state";

const clipLine = (line) => line.slice(0, LINE_MAX_CHARS);

export const plainText = (text) =>
  String(text ?? "")
    .slice(0, TEXT_MAX_CHARS)
    .split("\n")
    .map(clipLine)
    .join("\n")
    .replace(UNSEEN_CHARS, "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/!?\[([^[\]]*)\]\([^)[]*\)/g, "$1")
    .replace(/\*\*|__|~~|`/g, "")
    .replace(/(^|\s)[*_]+(?=\S)/g, "$1")
    .replace(/(?<=[^\s*_])[*_]+(?=\s|$)/g, "")
    .replace(/\s+/g, " ")
    .trim();

const slug = (text) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const cellsOf = (line) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.replace(/\\\|/g, "|").trim());

const isRule = (line) => line.includes("|") && line.includes("-") && /^[\s:|-]+$/.test(line);
const isTableLine = (line) => line.trim().startsWith("|");

function readTable(lines, start, heading) {
  const header = cellsOf(lines[start]).map((cell) => plainText(cell).toLowerCase());
  const rows = [];
  let at = start + 2;
  while (at < lines.length && isTableLine(lines[at])) {
    rows.push(cellsOf(lines[at]));
    at += 1;
  }
  return { table: { heading, header, rows }, next: at };
}

const scanLines = (markdown) =>
  String(markdown ?? "")
    .slice(0, TEXT_MAX_CHARS)
    .split(/\r?\n/)
    .map((line) => (isTableLine(line) ? line : clipLine(line)));

const titleOf = (head) => (head[2] ?? "").trimEnd().replace(CLOSING_MARKS, "").trimEnd();

export function scanMarkdown(markdown) {
  const lines = scanLines(markdown);
  const tables = [];
  const prose = [];
  let heading = "";
  let fenced = false;
  let at = 0;
  while (at < lines.length) {
    const line = lines[at];
    if (FENCE.test(line)) {
      fenced = !fenced;
      at += 1;
      continue;
    }
    const head = fenced ? null : HEADING.exec(line);
    if (head) {
      const title = plainText(titleOf(head));
      if (head[1].length > 1) heading = title;
      prose.push({ text: null, heading, level: head[1].length, title });
      at += 1;
      continue;
    }
    if (fenced) {
      at += 1;
      continue;
    }
    if (isTableLine(line) && isRule(clipLine(lines[at + 1] ?? ""))) {
      const read = readTable(lines, at, heading);
      tables.push(read.table);
      prose.push({ text: "", heading });
      at = read.next;
      continue;
    }
    if (isTableLine(line)) {
      at += 1;
      continue;
    }
    prose.push({ text: line, heading });
    at += 1;
  }
  return { tables, prose };
}

function statusWordOf(text) {
  const match = WORD_STATUS.exec(text);
  if (!match) return null;
  const rest = match[2].replace(NOTE_LEAD, "").trim();
  return { ...STATUS_WORDS[match[1].toLowerCase()], note: WRAPPED.exec(rest)?.[1] ?? rest };
}

function unmarked(text, words) {
  return (words && statusWordOf(text)) || { bucket: "pending", word: "", note: text };
}

function markOf(cell, words) {
  const clean = String(cell ?? "").replace(VARIATION, "");
  let best = null;
  for (const entry of MARKS) {
    const index = clean.indexOf(entry.mark);
    if (index >= 0 && (best === null || index < best.index)) best = { ...entry, index };
  }
  const spoken = words ? statusWordOf(plainText(clean)) : null;
  if (spoken) return spoken;
  if (best === null) return unmarked(plainText(clean), words);
  return {
    bucket: best.bucket,
    word: best.word,
    note: plainText(clean.slice(0, best.index) + clean.slice(best.index + best.mark.length)),
  };
}

const columnOf = (header, test) => header.findIndex(test);

function uniqueId(taken, base) {
  let id = base;
  let count = taken.get(base) ?? 2;
  while (taken.has(id)) {
    id = `${base}-${count}`;
    count += 1;
  }
  taken.set(base, count);
  if (!taken.has(id)) taken.set(id, 2);
  return id;
}

function stepColumns(header) {
  return {
    number: columnOf(header, isNumber),
    step: columnOf(header, isExactly("step")),
    status: columnOf(header, isStatus),
    owner: columnOf(header, hasWord("owner")),
  };
}

const hasStatusColumns = (columns) =>
  columns.status >= 0 && (columns.number >= 0 || columns.step >= 0);

function stepRow(cells, { columns, ids, phaseId, words }, index) {
  const textColumn = columns.step >= 0 ? columns.step : columns.number + 1;
  const number = columns.number >= 0 ? plainText(cells[columns.number]) : "";
  const text = plainText(cells[textColumn]);
  if (text === "" && number === "") return null;
  const mark = markOf(cells[columns.status], words);
  return {
    id: uniqueId(ids, `${phaseId}-${number || index + 1}`),
    num: number,
    text,
    owner: columns.owner >= 0 ? plainText(cells[columns.owner]) : "",
    bucket: mark.bucket,
    word: mark.word,
    note: mark.note,
  };
}

function checklistPhases(tables, words = false) {
  const ids = new Map();
  const phaseIds = new Map();
  const phases = [];
  for (const table of tables) {
    const columns = stepColumns(table.header);
    if (!hasStatusColumns(columns)) continue;
    const phaseId = uniqueId(phaseIds, slug(table.heading) || "steps");
    const rows = table.rows
      .map((cells, index) => stepRow(cells, { columns, ids, phaseId, words }, index))
      .filter((row) => row !== null);
    if (rows.length === 0) continue;
    phases.push({
      id: phaseId,
      name: table.heading || "Steps",
      done: rows.filter((row) => row.bucket === "done"),
      left: rows.filter((row) => row.bucket !== "done"),
    });
  }
  return phases;
}

function pendingRow(cells, columns, ids, phaseId, index) {
  const raw = plainText(cells[columns.step]);
  if (raw === "") return null;
  const numbered = STEP_NUMBER.exec(raw);
  const number = numbered ? numbered[1] : String(index + 1);
  return {
    id: uniqueId(ids, `${phaseId}-${number}`),
    num: number,
    text: numbered ? numbered[2] : raw,
    owner: columns.owner >= 0 ? plainText(cells[columns.owner]) : "",
    bucket: "pending",
    word: "",
    note: "",
  };
}

function draftPhases(tables, anywhere) {
  const ids = new Map();
  const phaseIds = new Map();
  const phases = [];
  for (const table of tables) {
    const columns = stepColumns(table.header);
    if (columns.step < 0 || columns.status >= 0) continue;
    if (!anywhere && !STEP_SECTION.test(table.heading)) continue;
    const phaseId = uniqueId(phaseIds, slug(table.heading) || "steps");
    const rows = table.rows
      .map((cells, index) => pendingRow(cells, columns, ids, phaseId, index))
      .filter((row) => row !== null);
    if (rows.length === 0) continue;
    phases.push({ id: phaseId, name: table.heading || "Steps", done: [], left: rows });
  }
  return phases;
}

function callRows(table, decisionTest) {
  const number = columnOf(table.header, isNumber);
  const decision = columnOf(table.header, decisionTest);
  const fallback = columnOf(table.header, hasWord("default"));
  if (decision < 0) return [];
  const ids = new Map();
  return table.rows
    .map((cells, index) => ({
      id: uniqueId(ids, `call-${plainText(cells[number]) || index + 1}`),
      num: number >= 0 ? plainText(cells[number]) : "",
      decision: plainText(cells[decision]),
      fallback: fallback >= 0 ? plainText(cells[fallback]) : "",
    }))
    .filter((row) => row.decision !== "");
}

const isDecisionHeader = (header) => header.includes("decision");
const isQuestionHeader = (header) => header.includes("decision") || header.includes("question");

function yourCallFrom(tables) {
  const table = tables.find(
    (item) => item.header.some(isDecisionHeader) && item.header.some(hasWord("default"))
  );
  return table ? callRows(table, isDecisionHeader) : [];
}

function listQuestions(prose) {
  const ids = new Map();
  const rows = [];
  for (const line of prose) {
    const item = line.text === null ? null : LIST_ITEM.exec(line.text);
    if (!item || !/open questions/i.test(line.heading)) continue;
    const [decision, ...rest] = plainText(item[1]).split(/\bDefault\b/i);
    rows.push({
      id: uniqueId(ids, `call-${rows.length + 1}`),
      num: String(rows.length + 1),
      decision: decision.replace(/[\s:—-]+$/, "").trim(),
      fallback: rest
        .join(" ")
        .replace(/^[\s:—-]+/, "")
        .trim(),
    });
  }
  return rows;
}

function openQuestions({ tables, prose }) {
  const table = tables.find(
    (item) => /open questions/i.test(item.heading) && item.header.some(isQuestionHeader)
  );
  if (table) return callRows(table, isQuestionHeader);
  return listQuestions(prose);
}

function statusLine(prose) {
  for (const line of prose) {
    const match =
      line.text === null ? null : STATUS_LINE.exec(line.text.replace(/^>\s*/, "").trim());
    if (match) return plainText(match[1]).replace(/^[:\s]+/, "");
  }
  return "";
}

const skippedProse = (text, words) =>
  /^Legend:/i.test(text) ||
  (words && /^(?:Updated|Status values):/i.test(text)) ||
  PLAN_LINK.test(text) ||
  STATUS_LINE.test(text);

function proseNotes(prose, words) {
  const notes = [];
  let paragraph = [];
  const flush = () => {
    if (paragraph.length > 0) notes.push(plainText(paragraph.join(" ")));
    paragraph = [];
  };
  for (const line of prose) {
    if (line.text === null) {
      flush();
      continue;
    }
    const text = line.text.replace(/^>\s?/, "").trim();
    if (text === "" || skippedProse(text, words)) {
      flush();
      continue;
    }
    const item = LIST_ITEM.exec(text);
    if (item) {
      flush();
      notes.push(plainText(item[1]));
      continue;
    }
    paragraph.push(text);
  }
  flush();
  return notes.filter((note) => note !== "");
}

function checklistNotes(prose, words) {
  const status = statusLine(prose);
  return [...(status === "" ? [] : [status]), ...proseNotes(prose, words)].slice(0, NOTES_MAX);
}

function headingNotes(prose) {
  return prose
    .filter((line) => line.text === null && line.level === 2)
    .map((line) => line.title)
    .filter((title) => title !== "")
    .slice(0, NOTES_MAX);
}

const rowsOf = (phases) => phases.flatMap((phase) => [...phase.done, ...phase.left]);

const doneIn = (rows) => rows.filter((row) => row.bucket === "done").length;

function countOf(rows) {
  if (rows.length === 0) return null;
  return { done: doneIn(rows), total: rows.length };
}

function headerLine(rows, noun) {
  const done = doneIn(rows);
  const count =
    noun === "tasks"
      ? MESSAGES.tasksDone(done, rows.length)
      : MESSAGES.stepsDone(done, rows.length);
  const running = rows.find((row) => row.bucket === "running");
  if (running) return `${count} ${running.text}.`;
  const waiting = rows.find((row) => row.bucket === "waiting");
  if (waiting) return `${count} ${MESSAGES.waitingOn(waiting.text)}`;
  return `${count} ${MESSAGES.idle}`;
}

function taskRows(tasks) {
  const ids = new Map();
  return (Array.isArray(tasks) ? tasks : [])
    .filter((task) => task && typeof task.subject === "string" && task.subject !== "")
    .map((task, index) => ({
      id: uniqueId(ids, `task-${task.id ?? index + 1}`),
      num: "",
      text: plainText(task.subject),
      owner: "",
      bucket: Object.hasOwn(TASK_BUCKET, task.status) ? TASK_BUCKET[task.status] : "pending",
      word: "",
      note: "",
    }));
}

const pad = (value) => String(value).padStart(2, "0");

export function clockTime(at) {
  const date = new Date(at);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function ownStatus(prose) {
  const section = prose.findIndex((line) => line.text === null && line.level > 1);
  return statusLine(section < 0 ? prose : prose.slice(0, section));
}

function approvalNote(pointer, entry, planText, kind) {
  const approved = pointer?.approved;
  if (kind !== "draft" || approved?.via !== "chat" || approved.plan !== entry?.plan) return null;
  if (!DRAFT_STATUS.test(ownStatus(scanMarkdown(planText).prose))) return null;
  return MESSAGES.approvedChat(clockTime(approved.at));
}

function emptyModel(pointer, entry, labels) {
  const topics = Array.isArray(pointer?.topics) ? pointer.topics : [];
  return {
    kind: "none",
    topic: entry?.topic ?? null,
    topics: topics.map((item) => item.topic),
    labels,
    header: "",
    count: null,
    phases: [],
    yourCall: [],
    notes: [],
    tasks: taskRows(pointer?.tasks),
    next: plainText(pointer?.next) === "" ? null : plainText(pointer.next),
    approval: null,
    missing: false,
  };
}

function checklistModel(base, checklist, words) {
  const scanned = scanMarkdown(checklist);
  const phases = checklistPhases(scanned.tables, words);
  const header = phases.length === 0 ? MESSAGES.noStatusTable : headerLine(rowsOf(phases), "steps");
  return {
    ...base,
    kind: "checklist",
    header,
    count: countOf(rowsOf(phases)),
    phases,
    yourCall: yourCallFrom(scanned.tables),
    notes: checklistNotes(scanned.prose, words),
  };
}

function draftHeader(prose, approved, plan) {
  if (!APPROVED_STATUS.test(ownStatus(prose))) return MESSAGES.draft;
  return approved && approved.plan === plan ? MESSAGES.approvedPlan : MESSAGES.claimedPlan;
}

function draftModel(base, plan, { approved, path }) {
  const scanned = scanMarkdown(plan);
  const phases = draftPhases(scanned.tables, false);
  const header = draftHeader(scanned.prose, approved, path);
  return { ...base, kind: "draft", header, phases, yourCall: openQuestions(scanned), notes: [] };
}

function planModeModel(base, plan) {
  const scanned = scanMarkdown(plan);
  const checked = checklistPhases(scanned.tables);
  const phases = checked.length > 0 ? checked : draftPhases(scanned.tables, true);
  const notes = phases.length > 0 ? [] : headingNotes(scanned.prose);
  const header = phases.length > 0 ? headerLine(rowsOf(phases), "steps") : MESSAGES.planMode;
  return { ...base, kind: "planmode", header, count: countOf(rowsOf(phases)), phases, notes };
}

function tasksModel(base) {
  return {
    ...base,
    kind: "tasks",
    header: headerLine(base.tasks, "tasks"),
    count: countOf(base.tasks),
  };
}

export function buildProgressModel({
  pointer = null,
  topic = null,
  checklist = null,
  plan = null,
  planMode = false,
  labels = {},
  words = false,
} = {}) {
  const topics = Array.isArray(pointer?.topics) ? pointer.topics : [];
  const entry = topics.find((item) => item.topic === topic) ?? topics[0] ?? null;
  const base = emptyModel(pointer, entry, labels);
  let model = base;
  if (typeof checklist === "string") model = checklistModel(base, checklist, words);
  else if (typeof plan === "string" && planMode) model = planModeModel(base, plan);
  else if (typeof plan === "string")
    model = draftModel(base, plan, { approved: pointer?.approved, path: entry?.plan });
  else if (base.tasks.length > 0) model = tasksModel(base);
  return { ...model, approval: approvalNote(pointer, entry, plan, model.kind) };
}

function resolvePath(from, relative) {
  const parts = relative.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const part of relative.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== "." && part !== "") parts.push(part);
  }
  return `/${parts.join("/")}`.replace(/^\/+/, "/");
}

export const usesStatusWords = (path) => typeof path === "string" && KIT_PATH.test(path);

export function isAllowedPath(path) {
  return (
    typeof path === "string" &&
    path.endsWith(".md") &&
    !path.split("/").includes("..") &&
    (CHECKLIST_PATH.test(path) || PLANS_FOLDER_PATH.test(path))
  );
}

const projectOf = (path) => PROJECT_ROOT.exec(path)?.[1];

export function pairedPlanPath(checklistPath, text) {
  const link = PLAN_LINK.exec(String(text ?? ""));
  if (!link || typeof checklistPath !== "string") return null;
  const path = resolvePath(checklistPath, link[1]);
  return isAllowedPath(path) && projectOf(path) === projectOf(checklistPath) ? path : null;
}

export function pairedChecklistPath(planPath) {
  const match = PLAN_PATH.exec(String(planPath ?? ""));
  if (!match) return null;
  return `${match[1]}/human-plan/${match[2]}/CHECKLIST.md`;
}

const sectionTitle = (heading) => plainText(heading).split(TITLE_CUT)[0].trim();

function sectionEnd(lines, from) {
  let fenced = false;
  for (let at = from; at < lines.length; at += 1) {
    if (FENCE.test(lines[at])) fenced = !fenced;
    const head = fenced ? null : HEADING.exec(lines[at]);
    if (head && head[1].length <= 2) return at;
  }
  return lines.length;
}

export function checklistSection(checklistPath, text, planPath) {
  if (typeof checklistPath !== "string" || typeof planPath !== "string") return null;
  const lines = scanLines(text);
  let fenced = false;
  let heading = -1;
  for (let at = 0; at < lines.length; at += 1) {
    const line = lines[at];
    if (FENCE.test(line)) fenced = !fenced;
    if (fenced) continue;
    const head = HEADING.exec(line);
    if (head) {
      heading = head[1].length === 2 ? at : -1;
      continue;
    }
    if (heading < 0 || line.trim() === "") continue;
    const link = SECTION_LINK.exec(line);
    const found = heading;
    heading = -1;
    if (!link || resolvePath(checklistPath, link[1]) !== planPath) continue;
    const title = plainText(titleOf(HEADING.exec(lines[found])));
    return {
      heading: title,
      title: sectionTitle(title),
      text: lines.slice(found, sectionEnd(lines, found + 1)).join("\n"),
    };
  }
  return null;
}

export function humanPlanFolder(planPath) {
  const match = PLAN_PATH.exec(String(planPath ?? ""));
  return match ? `${match[1]}/human-plan` : null;
}

export function checklistInFolder(folder, name) {
  if (typeof name !== "string" || name === "" || name.startsWith(".") || name.includes("/"))
    return null;
  const path = `${folder}/${name}/CHECKLIST.md`;
  return isAllowedPath(path) ? path : null;
}
