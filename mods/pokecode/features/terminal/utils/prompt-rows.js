const BAR = /^\s*[│┃▏▎▍▌╎╏] ?/;
const BOX_TOP = /\S {2,}┌─/;
const NOTES = /^Notes:\s*(.*)$/;
const NOTES_IDLE = /^(?:press n to add notes|Add notes on .*)$/;
const TRAILING = /\s+$/;

export const squash = (text) =>
  String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();

export const unbar = (row) => row.replace(BAR, "");

function previewBox(rows) {
  for (let at = 0; at < rows.length; at += 1) {
    const found = BOX_TOP.exec(rows[at]);
    if (found === null) continue;
    const col = found.index + found[0].length - 2;
    if (rows.slice(at + 1).some((row) => row[col] === "└")) return { at, col };
  }
  return null;
}

function notesIn(rows, col) {
  for (const row of rows) {
    const found = NOTES.exec(row.slice(col));
    if (found === null || row.slice(0, col).trim() !== "") continue;
    return NOTES_IDLE.test(found[1]) ? "" : found[1].trim();
  }
  return null;
}

export function flatten(rows, top, footer) {
  const start = Math.max(0, top);
  const box = previewBox(rows.slice(start, footer));
  if (box === null) return { rows, preview: false, notes: null };
  const first = start + box.at;
  const cut = rows.map((row, at) =>
    at >= first && at < footer && row.length > box.col
      ? row.slice(0, box.col).replace(TRAILING, "")
      : row
  );
  return { rows: cut, preview: true, notes: notesIn(rows.slice(first, footer), box.col) };
}
