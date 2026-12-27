export const ROW_HEIGHT = 16;
const ADVANCE = 0.6;
export const TAIL_LINES = 120;
export const SCROLL_LINES = 1500;
export const KEEP_ROWS = 2000;
export const MIN_COLUMNS = 20;
export const WHEEL_STEP_MAX = 12;

const ESCAPES = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\-_])/g;
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f]/g;
const TAB = /\t/g;
const TAB_WIDTH = 4;

export function cleanText(text) {
  return String(text ?? "")
    .replace(ESCAPES, "")
    .replace(/\r\n?/g, "\n")
    .replace(TAB, " ".repeat(TAB_WIDTH))
    .replace(CONTROLS, "");
}

const HISTORY_NOTICE = /^\[hc\] incomplete:/;

function trimBlankTail(rows) {
  let end = rows.length;
  while (end > 0 && rows[end - 1] === "") end -= 1;
  return rows.slice(0, end);
}

export function splitRows(text) {
  const rows = trimBlankTail(
    cleanText(text)
      .split("\n")
      .map((row) => row.trimEnd())
  );
  if (rows.length > 0 && HISTORY_NOTICE.test(rows[rows.length - 1]))
    return trimBlankTail(rows.slice(0, -1));
  return rows;
}

export function columnsFor(width, size) {
  if (!(width > 0) || !(size > 0)) return MIN_COLUMNS;
  return Math.max(MIN_COLUMNS, Math.floor(width / (size * ADVANCE)));
}

export function rowsFitting(height) {
  if (!(height > 0)) return 1;
  return Math.max(1, Math.floor(height / ROW_HEIGHT));
}

function wrapRow(row, columns) {
  if (row.length <= columns) return [row];
  const parts = [];
  for (let at = 0; at < row.length; at += columns) parts.push(row.slice(at, at + columns));
  return parts;
}

export function wrapRows(rows, columns, cap = KEEP_ROWS) {
  return rows.flatMap((row) => wrapRow(row, columns)).slice(-cap);
}

export function screenRows(text, columns, cap = KEEP_ROWS) {
  return wrapRows(splitRows(text), columns, cap);
}

export function clampOffset(offset, rows, height) {
  const most = Math.max(0, rows - height);
  return Math.min(most, Math.max(0, offset));
}

export function windowOf(rows, { height, offset }) {
  const fitted = Math.max(1, height);
  const held = clampOffset(offset, rows.length, fitted);
  const end = rows.length - held;
  return { rows: rows.slice(Math.max(0, end - fitted), end), offset: held, atBottom: held === 0 };
}

export function wheelLines(deltaY, carry = 0) {
  const total = carry + (Number.isFinite(deltaY) ? deltaY : 0) / ROW_HEIGHT;
  const lines = Math.max(-WHEEL_STEP_MAX, Math.min(WHEEL_STEP_MAX, Math.trunc(total)));
  return { lines, carry: total - Math.trunc(total) };
}

export function historyFor({ agent, scrolled }) {
  if (agent) return 0;
  if (scrolled) return SCROLL_LINES;
  return TAIL_LINES;
}
