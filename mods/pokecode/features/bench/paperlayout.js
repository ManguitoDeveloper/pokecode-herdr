/** @import { PaperEnv, PaperRecord, PaperRow } from "../../shared/theme/paper/paper.types.js" */
import {
  CHAR_WIDTH,
  bandPitches,
  blockInset,
  blockWidth,
  headingFont,
  paperGeometry,
} from "../../shared/theme/paper/paper.js";
import { diagramSize } from "./mermaidview.js";
import { cutBlocks } from "./paperblocks.js";
import { columnShares } from "./papertable.js";

const SNAP = 2;
const DIAGRAM_PAD = 12;
const CELL_PAD_RATIO = 2;
const TALL_LEVELS = 3;

/**
 * @param {number} height
 * @param {number} pitch
 */
export function lineCount(height, pitch) {
  const lines = height / pitch;
  const near = Math.round(lines);
  if (Math.abs(height - near * pitch) <= SNAP) return Math.max(1, near);
  return Math.max(1, Math.ceil(lines));
}

/**
 * @public
 * @param {string} text
 * @param {number} width
 * @param {number} size
 */
export function estimateLines(text, width, size) {
  return Math.max(1, Math.ceil((text.length * CHAR_WIDTH * size) / width));
}

/**
 * @public
 * @param {{ text: string, width: number, size: number, pitch: number, font: string, plain: boolean }} item
 */
export function measureKey({ text, width, size, pitch, font, plain }) {
  return `${plain ? "p" : "m"}:${font}:${size}:${pitch}:${width}:${text}`;
}

function linesOf(text, width, ctx, extra = {}) {
  if (text.trim() === "") return { lines: 1, measured: true };
  const { fontSize: size, pitch } = ctx.g;
  const item = { text, width, size, pitch, font: ctx.font, plain: false, ink: ctx.ink, ...extra };
  const mk = measureKey(item);
  ctx.seen.add(mk);
  const known = ctx.measures.get(mk);
  if (known !== undefined) return { lines: known, measured: true };
  ctx.items.set(mk, { mk, ...item });
  return { lines: estimateLines(text, width, item.size), measured: false };
}

function textRow(row, block, at, ctx) {
  const width = blockWidth(block, ctx.g);
  const { lines, measured } = linesOf(block.text, width, ctx);
  const { text, indent, quote, marker, marks, gap } = block;
  const key = `${row.key}-${at}`;
  return {
    key,
    kind: "md",
    text,
    indent,
    quote,
    marker,
    marks,
    gap,
    width,
    lines,
    measured,
    pitches: lines + gap,
  };
}

function cellsOf(block, ctx) {
  const room = ctx.g.textWidth - blockInset(block, ctx.g.pitch);
  const pad = ctx.g.zoom * CELL_PAD_RATIO;
  const shares = columnShares(block, { room, size: ctx.g.fontSize, pad });
  return block.cells.map((text, at) => {
    const outer = Math.floor(shares[at] * room);
    const width = Math.max(ctx.g.pitch, outer - pad * 2);
    return { text, outer, width, ...linesOf(text, width, ctx) };
  });
}

function tableRow(row, block, at, ctx) {
  const cells = cellsOf(block, ctx);
  const lines = Math.max(...cells.map((cell) => cell.lines));
  const inset = blockInset(block, ctx.g.pitch);
  const { gap, header } = block;
  const key = `${row.key}-${at}`;
  return { key, kind: "tablerow", cells, inset, header, gap, lines, pitches: lines + gap };
}

function ruleRow(row, block, at) {
  return { key: `${row.key}-${at}`, kind: "rule", gap: block.gap, pitches: 1 };
}

const ROW_BY_BLOCK = { text: textRow, row: tableRow, rule: ruleRow };

function mdRows(row, ctx) {
  ctx.texts.add(row.text);
  let blocks = ctx.cuts.get(row.text);
  if (blocks === undefined) {
    blocks = cutBlocks(row.text);
    ctx.cuts.set(row.text, blocks);
  }
  return blocks.map((block, at) => ROW_BY_BLOCK[block.kind](row, block, at, ctx));
}

function headingRows(row, ctx) {
  const level = Math.min(row.level, 6);
  const size = headingFont(ctx.g, level);
  const tall = Number(level <= TALL_LEVELS) + 1;
  const plain = { size, pitch: tall * ctx.g.pitch, plain: true };
  const { lines } = linesOf(row.text, ctx.g.textWidth, ctx, plain);
  return [{ ...row, level, size, tall, pull: 0, lines, pitches: tall * lines, gap: 0 }];
}

function codeRows(row, ctx) {
  const body = Math.ceil(ctx.env.codeHeight(row) / ctx.g.pitch);
  return [{ ...row, pitches: body + 2, gap: 1 }];
}

function imageRows(row, ctx) {
  if (row.state.status !== "ready") return [{ ...row, pitches: 1, gap: 0 }];
  const size = ctx.env.fitImage(row.state, ctx.g.textWidth);
  return [{ ...row, size, pitches: Math.ceil(size.height / ctx.g.pitch) + 1, gap: 1 }];
}

function diagramRows(row, ctx) {
  const size = diagramSize(row.state, ctx.g.wide);
  const body = Math.ceil((size.height + DIAGRAM_PAD) / ctx.g.pitch);
  return [{ ...row, size, body, pitches: body + 1, gap: 1 }];
}

const single = (row) => [{ ...row, pitches: 1, gap: 0 }];

const ROWS_BY_KIND = {
  heading: headingRows,
  md: mdRows,
  code: codeRows,
  more: single,
  diagram: diagramRows,
  diagramfoot: single,
  diagramnote: single,
  doclink: single,
  image: imageRows,
};

function settleHeadings(rows) {
  return rows.map((row, at) => {
    if (row.kind !== "heading" || row.level > TALL_LEVELS || at === 0) return row;
    if (rows[at - 1].gap === 0) return row;
    return { ...row, pull: 1, pitches: row.pitches - 1 };
  });
}

function place(rows, g) {
  let k0 = 0;
  return rows.map((row) => {
    const placed = { ...row, k0, y: g.top + k0 * g.pitch, px: row.pitches * g.pitch };
    k0 += row.pitches;
    return placed;
  });
}

function prune(map, keep) {
  for (const key of map.keys()) if (!keep.has(key)) map.delete(key);
}

/**
 * @param {{
 *   paper: PaperRecord,
 *   zoom: number,
 *   font: string,
 *   rows: PaperRow[],
 *   measures: Map<string, number>,
 *   env: PaperEnv,
 *   cuts?: Map<string, object[]>,
 * }} params
 */
export function layoutPaper({ paper, zoom, font, rows, measures, env, cuts = new Map() }) {
  const g = paperGeometry(paper, zoom);
  const items = new Map();
  const [seen, texts] = [new Set(), new Set()];
  const ctx = { g, font, measures, env, cuts, ink: paper.ink, items, seen, texts };
  const content = place(settleHeadings(rows.flatMap((row) => ROWS_BY_KIND[row.kind](row, ctx))), g);
  prune(measures, seen);
  prune(cuts, texts);
  const total = content.reduce((sum, row) => sum + row.pitches, 0);
  const band = bandPitches(paper.natural, total, g.steps);
  const top = { key: "pt", kind: "paperTop", pitches: 0, k0: 0, y: 0, px: g.top };
  const bottom = {
    key: "pb",
    kind: "paperBottom",
    pitches: 0,
    k0: band,
    y: g.top + band * g.pitch,
    px: g.bottom,
  };
  const fill = {
    key: "pf",
    kind: "paperFill",
    pitches: band - total,
    k0: total,
    y: g.top + total * g.pitch,
    px: (band - total) * g.pitch,
  };
  const middle = [...content];
  if (band > total) middle.push(fill);
  return { rows: [top, ...middle, bottom], items: [...items.values()], pitches: band };
}
