import { ANTIGRAVITY_EFFORTS } from "../../../../../../../shared/lib/harness/antigravity-controls.constants.js";
import { boxOf, rowsOf } from "./box.js";

const KIND_BY_TITLE = Object.freeze({ "Switch Model": "model", "Set Effort": "effort" });
const SEARCH_LINE = /^\s+─+$/;
const NAME_ROW = /^([> ]) (\S.*?)(\s+\(current\))?$/;
const KNOB = "◉";
const WORD = /\S+/g;
const REACH = 3;
const MAX_ROW = 1000;

const isHint = (row) => row.startsWith("Keyboard:") && row.includes("enter Select");

function levelsUnder(row = "") {
  const words = [...row.slice(0, MAX_ROW).matchAll(WORD)];
  const known = words.every(([word]) => ANTIGRAVITY_EFFORTS.includes(word));
  if (!known) return [];
  return words.map((match) => ({
    word: match[0],
    center: match.index + (match[0].length - 1) / 2,
  }));
}

function sliderOf(rows) {
  const at = rows.findIndex((row) => row.includes(KNOB));
  if (at === -1) return { effort: null, levels: [] };
  const column = rows[at].indexOf(KNOB);
  const levels = levelsUnder(rows[at + 1]);
  const near = levels.filter((level) => Math.abs(level.center - column) <= REACH);
  return {
    effort: near.length === 1 ? near[0].word : null,
    levels: levels.map((level) => level.word),
  };
}

function listOf(rows) {
  const from = rows.findIndex((row) => SEARCH_LINE.test(row));
  if (from === -1) return { names: [], cursor: null, current: null };
  const after = rows.slice(from + 1);
  const start = after.findIndex((row) => NAME_ROW.test(row));
  const tail = start === -1 ? [] : after.slice(start);
  const end = tail.findIndex((row) => !NAME_ROW.test(row));
  const found = (end === -1 ? tail : tail.slice(0, end)).map((row) => NAME_ROW.exec(row));
  const marked = found.filter((match) => match[1] === ">");
  return {
    names: found.map((match) => match[2]),
    cursor: marked.length === 1 ? marked[0][2] : null,
    current: found.find((match) => match[3] !== undefined)?.[2] ?? null,
  };
}

export function pickerOf(screen) {
  const below = boxOf(rowsOf(screen))?.below ?? [];
  const title = below.find((row) => row !== "");
  if (!Object.hasOwn(KIND_BY_TITLE, title) || !below.some(isHint)) return null;
  const kind = KIND_BY_TITLE[title];
  const list = kind === "model" ? listOf(below) : { names: [], cursor: null, current: null };
  return { kind, ...list, ...sliderOf(below) };
}
