import { ANTIGRAVITY_CANCEL } from "../antigravity.constants.js";
import { isRule } from "./box.js";

const ASK_HINT = "↑/↓ Navigate";
const OPTION = /^[> ] \d{1,2}\. \S/;
const HINTS = Object.freeze(["↑/↓ Navigate", "Keyboard:"]);
const MENU_HINT = "tab Complete";
const MENU_TITLE = "a menu";
const TRUST_QUESTION = "Do you trust the contents of this project?";
const TRUST_HINT = "↑/↓ Navigate · enter Confirm";
const TRUST_HINT_ROWS = 4;
const PAGE_HINT = "↑/↓ Navigate · esc Cancel";
const PAGE_COUNT = /^ {2}\(\d{1,7}–\d{1,7} of \d{1,7} lines\)$/;
const PAGE_TITLE = "a page";
const TITLE_MAX = 60;
const PICTURE_ROWS = 30;
const OPTION_MAX = 1000;

const dialogOf = (title, rows) => ({
  title: title.slice(0, TITLE_MAX),
  rows: rows.slice(0, PICTURE_ROWS),
});

const isHint = (row) => HINTS.some((hint) => row.trimStart().startsWith(hint));

function firstWords(row) {
  const words = row.trim();
  const gap = words.indexOf("  ");
  return gap === -1 ? words : words.slice(0, gap);
}

export function askBlock(rows) {
  if (!rows.at(-1)?.startsWith(ANTIGRAVITY_CANCEL)) return null;
  const rule = rows.findLastIndex(isRule);
  const block = rows.slice(rule + 1, -1);
  if (rule === -1) return null;
  if (!block.some((row) => row.trimStart().startsWith(ASK_HINT))) return null;
  if (!block.some((row) => row.length < OPTION_MAX && OPTION.test(row))) return null;
  return block.join("\n");
}

export function menuDialog(below) {
  const body = below.slice(0, -1);
  const hint = body.findLast(isHint);
  if (hint === undefined) return null;
  const completion = hint.includes(MENU_HINT);
  const title = completion ? MENU_TITLE : firstWords(body.find((row) => row !== ""));
  return { ...dialogOf(title, body), completion };
}

export function trustDialog(rows) {
  const tail = rows.slice(-TRUST_HINT_ROWS);
  if (!tail.some((row) => row.trim() === TRUST_HINT) || !rows.includes(TRUST_QUESTION)) return null;
  return dialogOf(TRUST_QUESTION, rows.slice(0, -1));
}

export function pageDialog(rows) {
  const [count, gap, hint] = rows.slice(-4);
  if (!PAGE_COUNT.test(count) || gap !== "" || hint?.trim() !== PAGE_HINT) return null;
  return dialogOf(PAGE_TITLE, rows.slice(0, -1));
}
