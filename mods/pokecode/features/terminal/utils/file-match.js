const FILE_TOOLS = new Set(["Edit", "Write"]);
const NUMBERED = /^( *)\d+(?= |$)/;
const OLD_MARKS = new Set([" ", "-"]);
const NEW_MARKS = new Set([" ", "+"]);

const exact = (text) => text;
const indented = (norm) => (text) =>
  text
    .replace(/^\t+/gm, (tabs) => "  ".repeat(tabs.length))
    .replace(/^( *)(.*)$/gm, (_, lead, body) => lead + norm(body));
const collapsed = indented((text) => text.replace(/[ \t]+/g, " "));
const compacted = indented((text) => text.replace(/[ \t]+/g, ""));

export const isFilePrompt = (prompt) =>
  prompt?.kind === "permission" && FILE_TOOLS.has(prompt.tool);

const trimmed = (text) => text.replace(/[ \t]+(?=\n|$)/g, "");

const unreturned = (text) => String(text).replace(/\r/g, "");

function rowsOf(detail, marked) {
  const rows = detail.split("\n");
  const first = NUMBERED.exec(rows[0]);
  if (first === null) return null;
  const width = first[0].length;
  const start = width + (marked ? 2 : 1);
  const found = [];
  for (const row of rows) {
    const gutter = row.slice(0, width);
    const last = found.at(-1);
    if (/^ *\d+$/.test(gutter) && (row.length === width || row[width] === " ")) {
      found.push({ mark: row[width + 1] ?? " ", text: row.slice(start), wrapped: false });
      continue;
    }
    if (gutter.trim() !== "" || last === undefined) return null;
    last.text += row.slice(start);
    last.wrapped = true;
  }
  return found;
}

function normOf(wrapped, texts) {
  if (wrapped) return compacted;
  return texts.some((text) => text.includes("\t")) ? collapsed : exact;
}

const same = (norm, shown, held) => trimmed(norm(shown)) === trimmed(norm(held));

function writeShown(detail, { content }) {
  if (typeof content !== "string") return null;
  const rows = rowsOf(detail, false);
  const lines = unreturned(content).replace(/\n$/, "").split("\n");
  if (rows === null || rows.length !== lines.length) return null;
  const norms = rows.map((row, at) => normOf(row.wrapped, [lines[at]]));
  if (!rows.every((row, at) => same(norms[at], row.text, lines[at]))) return null;
  return { exact: norms.every((norm) => norm === exact) };
}

function replaced(side, from, to, all) {
  if (all) return side.split(from).join(to);
  const at = side.indexOf(from);
  return side.slice(0, at) + to + side.slice(at + from.length);
}

function editShown(detail, { old_string, new_string, replace_all }) {
  if (typeof old_string !== "string" || typeof new_string !== "string") return null;
  const rows = rowsOf(detail, true);
  if (rows === null) return null;
  const texts = [old_string, new_string];
  const norm = normOf(
    rows.some((row) => row.wrapped),
    texts
  );
  const sideOf = (marks) =>
    norm(
      rows
        .filter((row) => marks.has(row.mark))
        .map((row) => `${row.text}\n`)
        .join("")
    );
  const [from, to] = texts.map((text) => norm(unreturned(text).replace(/[ \t]+(?=\n)/g, "")));
  const before = sideOf(OLD_MARKS);
  if (from === "" || !before.includes(from)) return null;
  const after = replaced(before, from, to, replace_all === true);
  if (trimmed(after) !== trimmed(sideOf(NEW_MARKS))) return null;
  return { exact: norm === exact };
}

const SHOWN_BY_TOOL = { Edit: editShown, Write: writeShown };

export function showsContent(prompt, input) {
  return SHOWN_BY_TOOL[prompt.tool](prompt.detail, input ?? {});
}
