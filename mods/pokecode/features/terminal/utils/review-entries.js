import { squash, unbar } from "./prompt-rows.js";

const REVIEW_WARNING = /^\s*⚠\s+You have not answered all questions\s*$/;
const REVIEW_ASK = /^\s*●\s+(\S.*)$/;
const REVIEW_ANSWER = /^\s*→\s*(.*)$/;
const BLANK = /^\s*$/;

export function reviewEntries(rows) {
  const entries = [];
  let warning = false;
  for (const raw of rows) {
    const row = unbar(raw);
    if (REVIEW_WARNING.test(row)) {
      warning = true;
      continue;
    }
    const asked = REVIEW_ASK.exec(row);
    if (asked !== null) {
      entries.push({ question: squash(asked[1]), answer: "" });
      continue;
    }
    const last = entries.at(-1);
    if (last === undefined || BLANK.test(row)) continue;
    const answered = REVIEW_ANSWER.exec(row);
    if (answered !== null) {
      last.answer = squash(answered[1]);
      continue;
    }
    const field = last.answer === "" ? "question" : "answer";
    last[field] = squash(`${last[field]} ${row}`);
  }
  return { entries, warning };
}
