import { parseScreen } from "./prompt.js";

export const STATES = Object.freeze({
  input: "input",
  working: "working",
  ask: "ask",
  dialog: "dialog",
  shell: "shell",
  starting: "starting",
  unknown: "unknown",
});

const INTERRUPT_HINT = /esc to interrupt/i;
const CANCEL_HINT = /[Ee]sc to cancel/;
const DIALOG_RULE = /^▔{5,}(?:\s.*)?$/;
const INPUT_RULE = /^─{5,}$/;
const EMPTY_PROMPT = /^❯\s*$/;
const PROMPT_MARK = /^[❯!]/;
const INDENTED = /^\s/;
const AGENT_ROW = /^\s+[⏺●◯○◉]\s+\S/;
const AGENT_OVERFLOW = /^\s+↓ \d+ more\s*$/;
const NOTICE_ROW = /^\s+⚠/;
const FOOTER_ROW = /^\s+(?:[⏵⏸]+\s|\? for shortcuts)/;
const PROMPT_ROW = /^❯\s*(.*)$/;
const PLACEHOLDER_ROW = /^❯\sTry "[^"]*"\s*$/;
const SWITCH_TITLE = "Switch model?";
const SWITCH_YES = /^❯ 1\. Yes, switch to (.+)$/;
const SWITCH_NO = "2. No, go back";
const LIMIT_LINE =
  /You've used (\d{1,3})% of your (session|weekly|[a-z][a-z -]{0,30}) limit(?: · resets ([^·]+?))?\s*(?:·|$)/;
const SEGMENT_GAP = /\s{2,}/;
const LEADING_MARKS = /^[^\p{L}\p{N}]+/u;
const FOOTER_ROWS = 3;
const NOTICE_ROWS = 6;
const TITLE_MAX = 60;
const PICTURE_ROWS = 30;
const FALLBACK_TITLE = "a screen";

export const dialogReason = (dialog) => `Claude is showing ${dialog.title} in the terminal`;

const rowsOf = (screen) => String(screen ?? "").split("\n");
const filledOf = (rows) => rows.filter((line) => line.trim() !== "");

const ruleRows = (rows) =>
  rows.flatMap((row, index) => (INPUT_RULE.test(row.trim()) ? [index] : []));

const isAgentRow = (row) => AGENT_ROW.test(row) || AGENT_OVERFLOW.test(row);

function withoutAgentList(tail) {
  let end = tail.length;
  while (end > 0 && (tail[end - 1].trim() === "" || isAgentRow(tail[end - 1]))) end -= 1;
  return tail.slice(0, end);
}

function withoutNotice(shown) {
  const last = shown.findLastIndex((row) => row.trim() !== "");
  if (last < 1 || last > NOTICE_ROWS || !NOTICE_ROW.test(shown[0]) || !FOOTER_ROW.test(shown[last]))
    return { notice: null, rest: shown };
  const block = shown.slice(0, last);
  if (!block.every((row) => row.trim() === "" || INDENTED.test(row)))
    return { notice: null, rest: shown };
  return {
    notice: filledOf(block)
      .map((row) => row.trim())
      .join(" "),
    rest: shown.slice(last),
  };
}

export function inputBox(rows) {
  const rules = ruleRows(rows);
  if (rules.length < 2) return null;
  const [top, bottom] = rules.slice(-2);
  const { notice, rest } = withoutNotice(withoutAgentList(rows.slice(bottom + 1)));
  const footer = filledOf(rest);
  if (rest.length > FOOTER_ROWS || !PROMPT_MARK.test((rows[top + 1] ?? "").trim())) return null;
  if (!footer.every((row) => INDENTED.test(row))) return null;
  return { draft: rows.slice(top + 1, bottom), footer, notice };
}

export function dialogBlock(screen) {
  const rows = rowsOf(screen).map((row) => row.trim());
  const rule = rows.findLastIndex((row) => DIALOG_RULE.test(row));
  if (rule === -1) return null;
  const block = rows.slice(rule + 1).filter((row) => row !== "");
  if (block.length < 3 || block[0] !== SWITCH_TITLE || block.at(-1) !== SWITCH_NO) return null;
  if (!SWITCH_YES.test(block.at(-2))) return null;
  return block.join("\n");
}

export function switchDialog(screen) {
  return dialogBlock(screen) !== null;
}

function emptyDraft(draft) {
  return draft.length === 1 && (EMPTY_PROMPT.test(draft[0]) || PLACEHOLDER_ROW.test(draft[0]));
}

function draftText(draft) {
  if (emptyDraft(draft)) return "";
  const [first = "", ...rest] = draft.map((row) => row.trim());
  const found = PROMPT_ROW.exec(first);
  if (found === null) return "";
  return [found[1], ...rest].filter((row) => row !== "").join(" ");
}

const lastRule = (rows, pattern) => rows.findLastIndex((row) => pattern.test(row.trim()));

function titleOf(row) {
  const first = row.replace(LEADING_MARKS, "").trim().split(SEGMENT_GAP)[0];
  if (first === "") return FALLBACK_TITLE;
  return first.slice(0, TITLE_MAX);
}

function dialogStart(rows) {
  const dialogRule = lastRule(rows, DIALOG_RULE);
  if (dialogRule !== -1) return dialogRule + 1;
  return lastRule(rows, INPUT_RULE) + 1;
}

function dialogOf(rows) {
  const body = rows.slice(dialogStart(rows));
  const filled = filledOf(body);
  const picture = filled.slice(0, PICTURE_ROWS).map((row) => row.replace(/\s+$/, ""));
  return { title: filled.length === 0 ? FALLBACK_TITLE : titleOf(filled[0]), rows: picture };
}

function opensBlock(rows) {
  const start = dialogStart(rows);
  return start > 0 && filledOf(rows.slice(start)).length > 0;
}

function isDialog(screen, rows) {
  if (switchDialog(screen)) return true;
  if (CANCEL_HINT.test(filledOf(rows).at(-1) ?? "")) return true;
  return ruleRows(rows).length < 2 && opensBlock(rows);
}

const realAsk = (prompt) =>
  prompt !== null && (prompt.kind !== "permission" || prompt.tool !== null);

function limitOf(rows) {
  for (let at = rows.length - 1; at >= 0; at -= 1) {
    const found = LIMIT_LINE.exec(rows[at]);
    if (found !== null)
      return { pct: Number(found[1]), window: found[2], resetsText: found[3]?.trim() ?? null };
  }
  return null;
}

function stateOf({ asking, dialog, box }) {
  if (asking) return STATES.ask;
  if (dialog !== null) return STATES.dialog;
  if (box === null) return STATES.starting;
  if (box.footer.some((line) => INTERRUPT_HINT.test(line))) return STATES.working;
  return STATES.input;
}

export function readScreen(screen) {
  const rows = rowsOf(screen);
  const prompt = parseScreen(screen);
  const box = inputBox(rows);
  const asking = realAsk(prompt);
  const dialog = !asking && isDialog(screen, rows) ? dialogOf(rows) : null;
  const state = stateOf({ asking, dialog, box });
  const draft = box === null ? null : { empty: emptyDraft(box.draft), text: draftText(box.draft) };
  const limit = limitOf(rows);
  const key = JSON.stringify([
    state,
    prompt?.key ?? null,
    dialog?.title ?? null,
    dialog?.rows.join("\n") ?? null,
    draft?.empty ?? null,
  ]);
  return { state, prompt, dialog, draft, limit, key };
}
