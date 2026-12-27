const RULE = /^ {0,3}([-*_])(?: *\1){2,} *$/;
const QUOTE = /^ {0,3}> ?(.*)$/;
const ITEM = /^( *)([-*+]|\d{1,9}[.)])[ \t]+(\S.*)$/;
const HTML = /^ {0,3}</;
const DELIMITER_CELL = /^\s*:?-+:?\s*$/;
const RUN = /`[^`]*`|\S+/g;
const LINK_TEXT = /\[([^\]]*)\]\([^)]*\)/g;
const CELL_SPLIT = /(?<!\\)\|/;
const LINK_MARK =
  /!?\[[^\]\n]+\]\(\s*(?:<[^>\n]*>|[^)\s]+)(?:\s+"[^"]*")?\s*\)|<[a-z][a-z0-9+.-]*:[^>\s]*>|https?:\/\/[^\s<>[\]]*[^\s<>[\].,;:!?)'"]/gi;
const STRONG_MARK = /\*\*(?=\S)[^*\n]+\*\*|__(?=\S)[^_\n]+__/g;
const RUN_CAP = 12;
const BULLET = "•";

const isBlank = (line) => line.trim() === "";
const indentOf = (line) => line.length - line.trimStart().length;

function startsBlock(line, next) {
  return (
    RULE.test(line) ||
    QUOTE.test(line) ||
    ITEM.test(line) ||
    HTML.test(line) ||
    isTableStart(line, next)
  );
}

function isTableStart(line, next) {
  if (next === undefined || !line.includes("|") || !next.includes("-")) return false;
  const cells = splitCells(next);
  return (
    cells.length === splitCells(line).length && cells.every((cell) => DELIMITER_CELL.test(cell))
  );
}

/**
 * @public
 * @param {string} text
 */
export function linkMarks(text) {
  return [...text.matchAll(LINK_MARK)]
    .filter((found) => !found[0].startsWith("!"))
    .map((found) => [found.index, found.index + found[0].length]);
}

/**
 * @public
 * @param {string} text
 */
export function strongMarks(text) {
  return [...text.matchAll(STRONG_MARK)].map((found) => [
    found.index,
    found.index + found[0].length,
  ]);
}

function textBlock(text, ctx, extra = {}) {
  return {
    kind: "text",
    text,
    indent: ctx.indent,
    quote: ctx.quote,
    marker: null,
    list: ctx.list,
    marks: linkMarks(text),
    gap: 1,
    ...extra,
  };
}

function paragraph(lines, from, ctx) {
  let end = from + 1;
  const html = HTML.test(lines[from]);
  while (end < lines.length && !isBlank(lines[end])) {
    if (!html && startsBlock(lines[end], lines[end + 1])) break;
    end += 1;
  }
  const text = lines
    .slice(from, end)
    .map((line) => line.trimStart())
    .join("\n");
  return { blocks: [textBlock(text, ctx)], end };
}

function quoteRun(lines, from, ctx) {
  const inner = [];
  let end = from;
  while (end < lines.length && QUOTE.test(lines[end])) {
    inner.push(QUOTE.exec(lines[end])[1]);
    end += 1;
  }
  return { blocks: cut(inner, { ...ctx, quote: ctx.quote + 1 }), end };
}

function longestRun(cell) {
  const visible = cell.replace(LINK_TEXT, "$1").replace(/[*~]/g, "");
  return Math.max(0, ...(visible.match(RUN) ?? []).map((run) => run.length));
}

function columnSizes(rows) {
  const count = rows[0].length;
  const column = (at) => rows.map((row) => row[at] ?? "");
  return {
    weights: Array.from({ length: count }, (_, at) =>
      Math.max(1, ...column(at).map((cell) => cell.length))
    ),
    runs: Array.from({ length: count }, (_, at) =>
      Math.min(RUN_CAP, Math.max(1, ...column(at).map(longestRun)))
    ),
  };
}

function splitCells(line) {
  const trimmed = line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "");
  return trimmed.split(CELL_SPLIT).map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

function tableRun(lines, from, ctx) {
  let end = from + 2;
  while (end < lines.length && !isBlank(lines[end]) && lines[end].includes("|")) end += 1;
  const head = splitCells(lines[from]);
  const body = lines
    .slice(from + 2, end)
    .map((line) => head.map((_, at) => splitCells(line)[at] ?? ""));
  const sizes = columnSizes([head, ...body]);
  const strong = head.map((cell) => (cell === "" ? cell : `**${cell}**`));
  const rows = [strong, ...body];
  const blocks = rows.map((cells, at) => ({
    kind: "row",
    cells,
    ...sizes,
    header: at === 0,
    indent: ctx.indent,
    quote: ctx.quote,
    list: ctx.list,
    gap: Number(at === rows.length - 1),
  }));
  return { blocks, end };
}

function itemLines(lines, from, column) {
  const body = [lines[from].slice(column)];
  let end = from + 1;
  while (end < lines.length) {
    const line = lines[end];
    if (isBlank(line)) {
      const next = lines.slice(end).find((one) => !isBlank(one));
      if (next === undefined || indentOf(next) < column) break;
      body.push("");
      end += 1;
      continue;
    }
    const nested = indentOf(line) >= column;
    const lazy = !isBlank(lines[end - 1]) && !startsBlock(line, lines[end + 1]);
    if (!nested && !lazy) break;
    body.push(nested ? line.slice(column) : line.trimStart());
    end += 1;
  }
  return { body, end };
}

function markerOf(raw) {
  if (/^\d/.test(raw)) return raw;
  return BULLET;
}

function listItem(lines, from, ctx) {
  const found = ITEM.exec(lines[from]);
  const column = lines[from].length - found[3].length;
  const { body, end } = itemLines(lines, from, column);
  const blocks = cut(body, { ...ctx, indent: ctx.indent + 1 });
  const first = blocks[0];
  if (first?.kind === "text") {
    blocks[0] = { ...first, indent: ctx.indent, marker: markerOf(found[2]) };
  }
  return { blocks, end };
}

function ruleBlock(ctx) {
  return { kind: "rule", indent: ctx.indent, quote: ctx.quote, list: ctx.list, gap: 0 };
}

function takeBlock(lines, at, ctx) {
  const line = lines[at];
  if (RULE.test(line)) return { blocks: [ruleBlock(ctx)], end: at + 1 };
  if (QUOTE.test(line)) return quoteRun(lines, at, ctx);
  if (ITEM.test(line)) return listItem(lines, at, ctx);
  if (isTableStart(line, lines[at + 1])) return tableRun(lines, at, ctx);
  return paragraph(lines, at, ctx);
}

function listKind(line) {
  const marker = ITEM.exec(line)[2];
  if (/^\d/.test(marker)) return "number";
  return marker;
}

function nextRun(run, line, ctx) {
  if (!ITEM.test(line)) return null;
  if (ctx.list !== null || run?.kind === listKind(line)) return run;
  return { id: `l${ctx.lists.count++}`, kind: listKind(line) };
}

function cut(lines, ctx) {
  const blocks = [];
  let at = 0;
  let run = null;
  while (at < lines.length) {
    if (isBlank(lines[at])) {
      at += 1;
      continue;
    }
    run = nextRun(run, lines[at], ctx);
    const taken = takeBlock(lines, at, { ...ctx, list: run?.id ?? ctx.list });
    blocks.push(...taken.blocks);
    at = taken.end;
  }
  return blocks;
}

function tightLists(blocks) {
  return blocks.map((block, at) => {
    const next = blocks[at + 1];
    if (block.kind !== "text" || block.list === null || next === undefined) return block;
    if (next.list !== block.list) return block;
    return { ...block, gap: 0 };
  });
}

/** @param {string} text */
export function cutBlocks(text) {
  const lines = String(text ?? "")
    .replace(/\t/g, "    ")
    .split("\n");
  return tightLists(cut(lines, { indent: 0, quote: 0, list: null, lists: { count: 0 } }));
}
