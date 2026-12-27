import { stripHidden } from "../../../shared/utils/file-names.js";
import { batchKey } from "./batch-key.js";
import { isFilePrompt } from "./file-match.js";
import { footerOf } from "./prompt-footer.js";
import { isBar, joinedBar, modernReview, modernTabs, reviewChoices } from "./prompt-modern.js";
import { flatten, squash, unbar } from "./prompt-rows.js";
import { CHAT_PLAIN, OPTION, collect, optionOf } from "./prompt-options.js";
import { reviewEntries } from "./review-entries.js";

const RULE = /^([─╌])\1{4,}$/;
const SOLID = /^─{5,}$/;
const DASHED = /^╌{5,}$/;
const CONFIRM_FOOTER = /^\s*[Ee]nter to confirm\b/;
const CHOICE_ROW = /^(\s*)(❯ | {2})(\S.*)$/;
const MAX_CONFIRM_ROWS = 4;
const TRUST_HEADER = /^Accessing workspace:/;
const TRUST_LEAD = /^Quick safety check: /;
const TRUST_TEXT = /^Quick safety check: Is this a project you created or one you trust/;
const TABS = /^\s*←|Submit\s*→|^\s*[☐☒✔]\s.*[☐☒✔]\s/;
const TAB_BAR = /^\s*←\s+(.*?)\s*✔\s*Submit\s*→\s*$/;
const TAB_MARK = /([☐☒])\s+(.*?)(?=\s+[☐☒]\s|\s*$)/g;
const CHAT_ROW = /^Chat about this$/;
const CHIP_ROW = /^\s*[☐☒]\s+\S/;
const CHOSEN = /\s✔$/;
const EDIT_HINT = /ctrl\+g to edit/;
const REVIEW_TITLE = /^\s*Review your answers\s*$/;
const REVIEW_READY = /^\s*Ready to submit your answers\?\s*$/;
const REVIEW_LOOKBACK = 6;
const BATCH_TITLE = "Claude needs your answer";
const TELL = /tell Claude what to do differently/i;
const AMENDING = /^No, /;
const NO_ROW = /^No(?:, and tell Claude what to do differently)?$/;
const TYPE_ROW = /^Type something\.$/;
const PLACEHOLDER = /^Type something(?: else)?\.?$/;
const HEADERS = Object.freeze({
  "Bash command": "Bash",
  "Edit file": "Edit",
  "Create file": "Write",
});
const HIDDEN =
  /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
const BOXED = /^│ ?/;
const MAX_DIGIT = 9;
const MAX_TEXT = 2000;
const BLANK = /^\s*$/;

export const MAX_BATCH = 4;

export const ROLES = Object.freeze({ tell: "tell", type: "type", chat: "chat" });

const TRUST_TITLE = "Do you trust this folder?";
const MODERN_TRUST_HEADER = "Trust this folder?";
const MODERN_TRUST_LEAD = "Files here can run code without asking.";

const SHOWN = /(\p{Extended_Pictographic}\ufe0f)|[\s\S]/gu;
const LAYOUT = new Set(["\t", "\n"]);

export const collapse = squash;

export const compact = (text) => String(text ?? "").replace(/\s+/g, "");

const codeOf = (mark) => mark.codePointAt(0).toString(16).toUpperCase().padStart(4, "0");

function marked(found, emoji) {
  if (emoji !== undefined || LAYOUT.has(found) || stripHidden(found) !== "") return found;
  return `‹U+${codeOf(found)}›`;
}

export function visibleText(text) {
  return String(text ?? "").replace(SHOWN, marked);
}

function nextContent(lines, from, end) {
  for (let at = from; at < end; at += 1) {
    if (!BLANK.test(lines[at])) return lines[at];
  }
  return null;
}

function blockStart(lines, footer) {
  for (let at = footer - 1; at >= 0; at -= 1) {
    if (!SOLID.test(lines[at])) continue;
    const next = nextContent(lines, at + 1, footer);
    if (next !== null && (OPTION.test(next) || CHAT_PLAIN.test(next))) continue;
    return at + 1;
  }
  return -1;
}

function consecutive(options) {
  return options.length >= 2 && options.every((option, index) => option.n === index + 1);
}

const oneCursor = (rows) => rows.filter((row) => row?.selected === true).length === 1;

const oneColumn = (options) => options.every((option) => option.col === options[0].col);

const aligned = (options) => oneCursor(options) && oneColumn(options);

function between(head) {
  const first = head.findIndex((line) => DASHED.test(line));
  if (first === -1) return [];
  const rest = head.slice(first + 1);
  const second = rest.findIndex((line) => DASHED.test(line));
  return (second === -1 ? rest : rest.slice(0, second)).map((line) => line.replace(/\s+$/, ""));
}

function trimBlock(rows) {
  const filled = rows.filter((row) => !BLANK.test(row));
  if (filled.length === 0) return "";
  const indent = Math.min(...filled.map((row) => row.match(/^\s*/)[0].length));
  return rows
    .map((row) => row.slice(indent))
    .join("\n")
    .replace(/^\n+|\n+$/g, "");
}

function unboxed(text) {
  const rows = text.split("\n");
  if (!rows.every((row) => BLANK.test(row) || BOXED.test(row))) return text;
  return rows.map((row) => row.replace(BOXED, "")).join("\n");
}

function roleOf(kind, option, last, modern) {
  if (kind === "question" && (modern ? last : TYPE_ROW.test(option.label))) return ROLES.type;
  if (kind === "permission" && last && NO_ROW.test(option.label)) return ROLES.tell;
  return null;
}

function kindOf({ text, modern }) {
  if (modern) return /(?:enter|space) to /.test(text) ? "question" : "permission";
  return /Enter to select/.test(text) ? "question" : "permission";
}

function permissionShape(head) {
  const dashed = head.filter((line) => DASHED.test(line)).length;
  const content = head.filter((line) => !BLANK.test(line) && !RULE.test(line));
  const header = squash(content[0] ?? "");
  return { sound: dashed === 2 && Object.hasOwn(HEADERS, header), tool: HEADERS[header] ?? null };
}

function subjectOf(head) {
  const first = head.findIndex((line) => DASHED.test(line));
  const lines = first === -1 ? [] : head.slice(0, first);
  const content = lines.filter((line) => !BLANK.test(line) && !RULE.test(line));
  return squash(content.slice(1).join(" "));
}

function lines(text) {
  return String(text ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.replace(/\s+$/, ""));
}

export function promptKey(prompt) {
  return JSON.stringify([
    prompt.kind,
    prompt.question,
    prompt.detail,
    prompt.options.map((option) => [option.n, option.role ?? option.label]),
    ...(isFilePrompt(prompt) ? [prompt.subject] : []),
  ]);
}

function choiceBlock(rows, footer) {
  let end = footer - 1;
  while (end >= 0 && BLANK.test(rows[end])) end -= 1;
  let start = end;
  while (start >= 0 && !BLANK.test(rows[start])) start -= 1;
  return { start: start + 1, end: end + 1 };
}

function confirmOptions(choices) {
  if (
    choices.length < 2 ||
    choices.length > MAX_CONFIRM_ROWS ||
    choices.some((match) => match === null)
  )
    return null;
  const labelColumn = choices[0][1].length;
  if (choices.some((match) => match[1].length !== labelColumn)) return null;
  if (choices.filter((match) => match[2] === "❯ ").length !== 1) return null;
  return choices.map((match, index) => ({
    n: index + 1,
    label: squash(match[3]),
    selected: match[2] === "❯ ",
    checked: null,
    col: labelColumn,
    description: "",
    role: null,
  }));
}

function isModernTrust(content) {
  if (squash(content[0]) !== MODERN_TRUST_HEADER) return false;
  return squash(content.join(" ")).includes(MODERN_TRUST_LEAD);
}

function isTrustDialog(content, modern) {
  if (modern) return isModernTrust(content);
  if (!TRUST_HEADER.test(squash(content[0]))) return false;
  const lead = content.findIndex((line) => TRUST_LEAD.test(squash(line)));
  return lead > 0 && TRUST_TEXT.test(squash(content.slice(lead).join(" ")));
}

function parseConfirm(rows, { at: footer, text, modern }, top) {
  if (!CONFIRM_FOOTER.test(text)) return null;
  const { start, end } = choiceBlock(rows, footer);
  const options = confirmOptions(rows.slice(start, end).map((row) => CHOICE_ROW.exec(row)));
  if (options === null) return null;
  const head = rows.slice(Math.max(0, top), start);
  const content = head.filter((line) => !BLANK.test(line) && !RULE.test(line));
  if (content.length === 0) return null;
  if (!isTrustDialog(content, modern)) return null;
  const detail = trimBlock(content);
  const prompt = {
    kind: "confirm",
    tool: null,
    title: TRUST_TITLE,
    subject: "",
    question: squash(content[0]),
    detail,
    options,
    cursor: options.findIndex((option) => option.selected),
    typing: false,
    answerable: top !== -1,
  };
  return {
    ...prompt,
    key: promptKey(prompt),
    raw: rows.slice(Math.max(0, top), footer).join("\n"),
  };
}

function tabOf(text, mark) {
  const truncated = text.endsWith("…");
  return { label: truncated ? text.slice(0, -1) : text, answered: mark === "☒", truncated };
}

function tabsOf(rows) {
  for (const row of rows) {
    const bar = TAB_BAR.exec(row);
    if (bar !== null)
      return Array.from(bar[1].matchAll(TAB_MARK), (mark) => tabOf(squash(mark[2]), mark[1]));
  }
  return null;
}

function batchRoles(options) {
  const count = options.length;
  if (count < 3 || !CHAT_ROW.test(options[count - 1].label)) return null;
  return options.map((option, index) => {
    const chosen = CHOSEN.test(option.label);
    const label = option.label.replace(CHOSEN, "");
    if (index === count - 1) return { ...option, label, chosen, role: ROLES.chat };
    if (index === count - 2) return { ...option, label, chosen, role: ROLES.type };
    return { ...option, label, chosen, role: null };
  });
}

function previewRoles(options) {
  if (options.length < 1) return null;
  return options.map((option) => ({
    ...option,
    label: option.label.replace(CHOSEN, ""),
    chosen: CHOSEN.test(option.label),
    role: null,
  }));
}

function modernRoles(options) {
  if (options.length < 2) return null;
  return options.map((option, index) => ({
    ...option,
    label: option.label.replace(CHOSEN, ""),
    chosen: CHOSEN.test(option.label),
    role: index === options.length - 1 ? ROLES.type : null,
  }));
}

function rolesFor(options, modern, chat) {
  if (modern) return modernRoles(options);
  return chat ? previewRoles(options) : batchRoles(options);
}

function batchPage({ footer, top, options, head, next, chat, raw, notes }) {
  const tabs = (footer.modern ? modernTabs(head) : tabsOf(head)) ?? [];
  const barAt = head.findIndex((line) => (footer.modern ? isBar(line) : TAB_BAR.test(line)));
  const content = head.slice(barAt + 1).filter((line) => !BLANK.test(line) && !RULE.test(line));
  const question = squash(content.map(unbar).join(" "));
  const roled = rolesFor(options, footer.modern, chat);
  const shaped = roled ?? options.map((option) => ({ ...option, chosen: false, role: null }));
  const cursor = shaped.findIndex((option) => option.selected);
  const editing = footer.modern ? options.at(-1).selected : EDIT_HINT.test(footer.text);
  const typeRow = shaped.findIndex((option) => option.role === ROLES.type);
  const prompt = {
    kind: "batch",
    page: "question",
    tool: null,
    title: BATCH_TITLE,
    subject: "",
    question,
    detail: "",
    tabs,
    options: shaped,
    next,
    multi: shaped.some((option) => option.checked !== null),
    cursor,
    onNext: next !== null && next.selected,
    editing,
    typing: editing && !chat && cursor === typeRow,
    review: null,
    preview: chat,
    notes: chat ? (notes ?? "") : null,
    answerable:
      roled !== null &&
      top !== -1 &&
      question !== "" &&
      !(chat && editing) &&
      oneColumn(options) &&
      shaped.every((option) => option.n <= MAX_DIGIT) &&
      oneCursor([...shaped, next]),
  };
  return { ...prompt, key: batchKey(tabs, question, shaped), raw };
}

function reviewPrompt(tabs, choices, review, raw) {
  const options = choices.map((option) => ({
    ...option,
    description: "",
    chosen: false,
    role: null,
  }));
  const prompt = {
    kind: "batch",
    page: "review",
    tool: null,
    title: BATCH_TITLE,
    subject: "",
    question: "Review your answers",
    detail: "",
    tabs,
    options,
    next: null,
    multi: false,
    cursor: options.findIndex((option) => option.selected),
    onNext: false,
    editing: false,
    typing: false,
    review,
    answerable: aligned(options),
  };
  return { ...prompt, key: batchKey(tabs, prompt.question, options), raw };
}

function parseReview(rows) {
  const at = rows.findLastIndex((row) => REVIEW_TITLE.test(row));
  if (at === -1) return null;
  const tabs = tabsOf(rows.slice(Math.max(0, at - REVIEW_LOOKBACK), at));
  const below = rows.slice(at + 1);
  const ready = below.findIndex((row) => REVIEW_READY.test(row));
  if (tabs === null || ready === -1) return null;
  const choices = below
    .slice(ready + 1)
    .filter((row) => !BLANK.test(row))
    .map(optionOf);
  if (
    choices.some((option) => option === null) ||
    !consecutive(choices) ||
    choices.length > MAX_CONFIRM_ROWS
  )
    return null;
  const { entries, warning } = reviewEntries(below.slice(0, ready));
  const raw = rows.slice(Math.max(0, at - REVIEW_LOOKBACK)).join("\n");
  return reviewPrompt(tabs, choices, { answers: entries, warning }, raw);
}

function questionOf(kind, content) {
  if (kind === "permission") return squash(content.at(-1) ?? "");
  const headed = CHIP_ROW.test(content[0] ?? "") || isBar(content[0] ?? "");
  const rest = headed ? content.slice(1) : content;
  return squash(rest.map(unbar).join(" "));
}

function typingOf(kind, cursor, shaped) {
  if (cursor === -1) return false;
  const row = shaped[cursor];
  if (kind === "permission" && cursor === shaped.length - 1 && AMENDING.test(row.label))
    return true;
  return row.role === ROLES.type || (row.role === ROLES.tell && TELL.test(row.label));
}

function plainPrompt(kind, { footer, top, options, head, chat, raw, notes }) {
  const content = head.filter((line) => !BLANK.test(line) && !RULE.test(line));
  const shape = kind === "permission" ? permissionShape(head) : { sound: true, tool: null };
  const shaped = options.map((option, index) => ({
    ...option,
    role: roleOf(kind, option, index === options.length - 1, footer.modern),
  }));
  const question = questionOf(kind, content);
  const cursor = shaped.findIndex((option) => option.selected);
  const editing = EDIT_HINT.test(footer.text);
  const prompt = {
    kind,
    tool: shape.tool,
    title: squash(content[0] ?? ""),
    subject: kind === "permission" ? subjectOf(head) : "",
    question,
    detail: kind === "permission" ? unboxed(trimBlock(between(head))) : "",
    options: shaped,
    cursor,
    typing: typingOf(kind, cursor, shaped),
    answerable:
      top !== -1 &&
      shape.sound &&
      !(chat && editing) &&
      aligned(options) &&
      shaped.every((option) => option.n <= MAX_DIGIT) &&
      question !== "",
  };
  const preview = kind === "question" && chat;
  const extra = kind === "question" ? { preview, notes: preview ? (notes ?? "") : null } : {};
  return { ...prompt, ...extra, key: promptKey(prompt), raw };
}

function modernForm(found) {
  const parts = { ...found, head: joinedBar(found.head) };
  const { options, head, top, raw } = parts;
  if (!head.some(isBar)) return null;
  const tabs = modernTabs(head);
  if (tabs !== null && reviewChoices(options)) {
    const review = modernReview(head, tabs);
    return review === null || top === -1 ? null : reviewPrompt(tabs, options, review, raw);
  }
  if (tabs !== null || options.some((option) => option.checked !== null)) return batchPage(parts);
  return plainPrompt("question", parts);
}

export function parseScreen(text) {
  const source = lines(text);
  const footer = footerOf(source);
  if (footer === null) return parseReview(source);
  const top = blockStart(source, footer.at);
  const flat = flatten(source, top, footer.at);
  const found = collect(flat.rows, Math.max(0, top), footer.at, flat.preview);
  const { options, head, next, chat } = found;
  if (!consecutive(options)) return parseConfirm(source, footer, top);
  const kind = kindOf(footer);
  const parts = {
    footer,
    top,
    options,
    head,
    next,
    chat,
    notes: flat.notes,
    raw: source.slice(Math.max(0, top), footer.at).join("\n"),
  };
  if (footer.modern && kind === "question") return modernForm(parts);
  if (
    kind === "question" &&
    (options.some((option) => option.checked !== null) || head.some((line) => TABS.test(line)))
  )
    return batchPage(parts);
  return plainPrompt(kind, parts);
}

export function samePrompt(shown, fresh) {
  return shown !== null && fresh !== null && shown.key === fresh.key;
}

const boxes = (prompt) => prompt.options.map((option) => option.checked).join();

const reviewed = (prompt) => JSON.stringify(prompt.review?.answers ?? null);

export function unmoved(shown, fresh) {
  return (
    samePrompt(shown, fresh) &&
    fresh.question === shown.question &&
    fresh.page === shown.page &&
    fresh.cursor === shown.cursor &&
    fresh.onNext === shown.onNext &&
    fresh.typing === shown.typing &&
    fresh.subject === shown.subject &&
    reviewed(fresh) === reviewed(shown) &&
    boxes(fresh) === boxes(shown)
  );
}

export function cleanText(text) {
  const clean = String(text ?? "")
    .replace(HIDDEN, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TEXT);
  return stripHidden(clean).trim() === "" ? "" : clean;
}

function movement(from, to) {
  const keys = [];
  for (let step = from; step < to; step += 1) keys.push("down");
  for (let step = from; step > to; step -= 1) keys.push("up");
  return keys;
}

function textPlan(prompt, option, text) {
  const send = { type: "text", text };
  if (prompt.typing && prompt.options[prompt.cursor].n === option.n) return [send];
  const index = prompt.options.findIndex((entry) => entry.n === option.n);
  const keys =
    option.role === ROLES.tell
      ? [...movement(Math.max(0, prompt.cursor), index), "tab"]
      : [String(option.n)];
  return [{ type: "keys", keys }, { type: "verify", n: option.n }, send];
}

function confirmPlan(prompt, option) {
  const target = prompt.options.findIndex((entry) => entry.n === option.n);
  const moves = movement(prompt.cursor, target);
  const press = [
    { type: "cursor", n: option.n },
    { type: "keys", keys: ["enter"] },
  ];
  if (moves.length === 0) return press;
  return [{ type: "keys", keys: moves }, ...press];
}

function leavingField(prompt, option, plan) {
  if (!prompt.typing || prompt.cursor < 1 || prompt.options[prompt.cursor].n === option.n)
    return plan;
  const above = prompt.options[prompt.cursor - 1].n;
  return [{ type: "keys", keys: ["up"] }, { type: "cursor", n: above }, ...plan];
}

export function planFor(prompt, choice) {
  if (prompt === null || prompt.answerable !== true || prompt.kind === "batch") return null;
  const option = prompt.options.find((entry) => entry.n === choice?.n);
  if (option === undefined) return null;
  if (prompt.kind === "confirm" || prompt.preview === true) return confirmPlan(prompt, option);
  const text = cleanText(choice.text);
  const digit = () => leavingField(prompt, option, [{ type: "keys", keys: [String(option.n)] }]);
  if (option.role === null) return digit();
  if (option.role === ROLES.type && !PLACEHOLDER.test(option.label)) return null;
  if (text === "") {
    if (option.role === ROLES.tell && !prompt.typing) return digit();
    return null;
  }
  return textPlan(prompt, option, text);
}

export function verifies(prompt, fresh, n) {
  if (!samePrompt(prompt, fresh) || fresh.typing !== true) return false;
  return fresh.options[fresh.cursor]?.n === n;
}

export function verifiesCursor(prompt, fresh, n) {
  if (!samePrompt(prompt, fresh)) return false;
  return fresh.options[fresh.cursor]?.n === n;
}
