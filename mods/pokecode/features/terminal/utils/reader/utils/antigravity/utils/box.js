const MAX_RULE = 1000;
const RULE = /^─{20,}$/;
const MARK = ">";
const SPINNER = /^[\u2801-\u28ff] \S/;
const BUSY_SPINNER = /^[\u2801-\u28ff] [A-Za-z ]{1,40}\.\.\.$/;

export function rowsOf(screen) {
  const rows = String(screen ?? "")
    .split("\n")
    .map((row) => row.trimEnd());
  while (rows.length > 0 && rows.at(-1) === "") rows.pop();
  return rows;
}

export const isRule = (row) => row.length <= MAX_RULE && RULE.test(row);

const isFirstRow = (row) => row === MARK || row.startsWith(`${MARK} `);
const isNextRow = (row) => row === "" || row.startsWith("  ");

export function boxOf(rows) {
  const bottom = rows.findLastIndex(isRule);
  const top = bottom < 1 ? -1 : rows.slice(0, bottom).findLastIndex(isRule);
  if (top === -1) return null;
  const width = rows[bottom].length;
  if (rows[top].length !== width) return null;
  const [first, ...rest] = rows.slice(top + 1, bottom);
  if (first === undefined || !isFirstRow(first) || !rest.every(isNextRow)) return null;
  if (![first, ...rest].every((row) => row.length <= width)) return null;
  const typed = [first.slice(MARK.length), ...rest].map((row) => row.trim());
  return {
    width,
    text: typed.filter((row) => row !== "").join(" "),
    below: rows.slice(bottom + 1),
    above: rows.slice(0, top),
  };
}

function sinceHistory({ above }) {
  return above.slice(above.findLastIndex(isFirstRow) + 1);
}

const SHELL_FOOTER = " activated bash mode";
const SHELL_MARK = "! ";

export function inShellMode(rows) {
  if (!rows.at(-1)?.startsWith(SHELL_FOOTER) || !isRule(rows.at(-2) ?? "")) return false;
  const top = rows.slice(0, -2).findLastIndex(isRule);
  return top !== -1 && `${rows[top + 1]} `.startsWith(SHELL_MARK);
}

export function promptStarts({ above }) {
  return above.flatMap((row, index) => (isFirstRow(row) && row !== MARK ? [index] : []));
}

export const spins = (box) => sinceHistory(box).some((row) => SPINNER.test(row));

export const busy = (box) => sinceHistory(box).some((row) => BUSY_SPINNER.test(row));
