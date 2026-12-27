import { squash } from "./prompt-rows.js";

const RULE = /^([─╌])\1{4,}$/;
export const OPTION = /^(\s*(?:❯\s+)?)(\d{1,2})\.\s+(?:\[( |x|X|✔|✓)\]\s+)?(\S.*)$/;
const NEXT_ROW = /^(\s*(?:❯\s+)?)(Next|Submit)\s*$/;
export const CHAT_PLAIN = /^\s*Chat about this\s*$/;
const BLANK = /^\s*$/;

export function optionOf(line) {
  const match = OPTION.exec(line);
  if (match === null) return null;
  return {
    n: Number(match[2]),
    label: squash(match[4]),
    selected: match[1].includes("❯"),
    checked: match[3] === undefined ? null : match[3] !== " ",
    col: match[1].length,
  };
}

function runStart(rows, start, end) {
  let expected = null;
  let first = -1;
  for (let at = end - 1; at >= start; at -= 1) {
    const option = optionOf(rows[at]);
    if (option === null) continue;
    if (expected !== null && option.n !== expected) break;
    first = at;
    expected = option.n - 1;
    if (option.n === 1) break;
  }
  return first;
}

function nextOf(line, last) {
  if (last === undefined || last.checked === null) return null;
  const found = NEXT_ROW.exec(line);
  if (found === null) return null;
  return { label: found[2], selected: found[1].includes("❯") };
}

export function collect(rows, start, end, preview) {
  const first = runStart(rows, start, end);
  if (first === -1) return { options: [], head: rows.slice(start, end), next: null, chat: false };
  const options = [];
  let next = null;
  let chat = false;
  for (let at = first; at < end; at += 1) {
    const option = optionOf(rows[at]);
    if (option !== null) {
      options.push({ ...option, description: "" });
      continue;
    }
    if (RULE.test(rows[at]) || BLANK.test(rows[at])) continue;
    if (CHAT_PLAIN.test(rows[at])) {
      chat = true;
      continue;
    }
    const last = options[options.length - 1];
    const pseudo = next === null ? nextOf(rows[at], last) : null;
    if (pseudo !== null) {
      next = pseudo;
      continue;
    }
    const field = preview ? "label" : "description";
    last[field] = squash(`${last[field]} ${rows[at]}`);
  }
  return { options, head: rows.slice(start, first), next, chat };
}
