/** @public */
export const MAX_ROWS = 1500;
/** @public */
export const MAX_CHARS = 4000;
const TAB_SIZE = 4;

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?([^\n]*)$/;
const BINARY = /^(Binary files .* differ|GIT binary patch)$/;

function expandTabs(text, tabSize) {
  if (!text.includes("\t")) return text;
  let column = 0;
  let out = "";
  for (const char of text) {
    if (char !== "\t") {
      out += char;
      column += 1;
      continue;
    }
    const width = tabSize - (column % tabSize);
    out += " ".repeat(width);
    column += width;
  }
  return out;
}

function clip(text, options) {
  const expanded = expandTabs(text, options.tabSize);
  if (expanded.length <= options.maxChars) return { text: expanded, clipped: false };
  return { text: expanded.slice(0, options.maxChars), clipped: true };
}

function makeRow(kind, text, numbers, options) {
  const { text: shown, clipped } = clip(text, options);
  return { kind, text: shown, oldNo: numbers.oldNo, newNo: numbers.newNo, clipped };
}

function startHunk(match) {
  return {
    oldNext: Number(match[1]),
    newNext: Number(match[3]),
    oldLeft: match[2] === undefined ? 1 : Number(match[2]),
    newLeft: match[4] === undefined ? 1 : Number(match[4]),
  };
}

function bodyRow(line, hunk, options) {
  const sign = line === "" ? " " : line[0];
  const body = line === "" ? "" : line.slice(1);
  if (sign === "\\") return makeRow("note", line.slice(2), { oldNo: null, newNo: null }, options);
  if (sign === "+") {
    hunk.newLeft -= 1;
    return makeRow("add", body, { oldNo: null, newNo: hunk.newNext++ }, options);
  }
  if (sign === "-") {
    hunk.oldLeft -= 1;
    return makeRow("del", body, { oldNo: hunk.oldNext++, newNo: null }, options);
  }
  hunk.oldLeft -= 1;
  hunk.newLeft -= 1;
  return makeRow("context", body, { oldNo: hunk.oldNext++, newNo: hunk.newNext++ }, options);
}

export function parseUnifiedDiff(text, options = {}) {
  const settings = {
    maxRows: options.maxRows ?? MAX_ROWS,
    maxChars: options.maxChars ?? MAX_CHARS,
    tabSize: options.tabSize ?? TAB_SIZE,
  };
  const rows = [];
  const meta = [];
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  let binary = false;
  let hunk = null;
  let truncated = false;
  const none = { oldNo: null, newNo: null };
  for (const line of lines) {
    const inBody = hunk !== null && (hunk.oldLeft > 0 || hunk.newLeft > 0 || line.startsWith("\\"));
    const match = inBody ? null : HUNK.exec(line);
    const isBinary = !inBody && match === null && BINARY.test(line);
    if (!inBody && match === null && !isBinary) {
      hunk = null;
      meta.push(line);
      continue;
    }
    if (rows.length >= settings.maxRows) {
      truncated = true;
      break;
    }
    if (isBinary) {
      binary = true;
      hunk = null;
      rows.push(makeRow("binary", line, none, settings));
      continue;
    }
    if (inBody) {
      rows.push(bodyRow(line, hunk, settings));
      continue;
    }
    hunk = startHunk(match);
    const header = makeRow("hunk", line, none, settings);
    rows.push({ ...header, section: match[5], oldStart: hunk.oldNext, newStart: hunk.newNext });
  }
  return { rows, binary, truncated, meta };
}
