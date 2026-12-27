import { squash } from "./prompt-rows.js";

const SOLO_BAR = /^\s*Ask · \S/;
const FORM_BAR = /^\s*Ask {2}(\S.*?) {3}Submit\s*$/;
const TAB_GAP = / {3}/;
const ANSWERED = / ✔$/;
const ENTRY = /^ {0,2}(\S.*?): +(\S.*)$/;
const CONTINUED = /^ {3,}(\S.*)$/;
const UNANSWERED = "Not answered";
const REVIEW_ROWS = ["Submit answers", "Cancel"];

const BAR_START = /^\s*Ask {2}\S/;
const BAR_END = /(?:^| {3})Submit\s*$/;
const BAR_ROWS = 3;

export function joinedBar(rows) {
  const from = rows.findIndex((row) => BAR_START.test(row));
  if (from === -1 || BAR_END.test(rows[from])) return rows;
  const end = rows.findIndex((row, at) => at > from && BAR_END.test(row));
  if (end === -1 || end - from >= BAR_ROWS) return rows;
  const bar = rows
    .slice(from, end + 1)
    .map((row, at) => (at === 0 ? row.trimEnd() : row.trim()))
    .join("   ");
  return [...rows.slice(0, from), bar, ...rows.slice(end + 1)];
}

export const isBar = (line) => SOLO_BAR.test(line) || FORM_BAR.test(line);

function tabOf(text) {
  const answered = ANSWERED.test(text);
  const shown = squash(text.replace(ANSWERED, ""));
  const truncated = shown.endsWith("…");
  return { label: truncated ? shown.slice(0, -1) : shown, answered, truncated };
}

export function modernTabs(rows) {
  const found = rows.map((row) => FORM_BAR.exec(row)).find((match) => match !== null);
  if (found === undefined) return null;
  return found[1].split(TAB_GAP).map(tabOf);
}

export const reviewChoices = (options) =>
  options.length === REVIEW_ROWS.length &&
  options.every((option, at) => option.label === REVIEW_ROWS[at]);

function entriesOf(rows) {
  const entries = [];
  for (const row of rows) {
    const found = ENTRY.exec(row);
    if (found !== null) {
      entries.push({ question: squash(found[1]), answer: squash(found[2]) });
      continue;
    }
    const last = entries.at(-1);
    const more = CONTINUED.exec(row);
    if (last === undefined || more === null) return null;
    last.answer = squash(`${last.answer} ${more[1]}`);
  }
  return entries;
}

const names = (tab, header) => {
  const shown = squash(header);
  return tab.truncated ? shown.startsWith(tab.label) : shown === tab.label;
};

export function modernReview(head, tabs) {
  const barAt = head.findIndex((line) => FORM_BAR.test(line));
  const rows = head.slice(barAt + 1).filter((line) => line.trim() !== "");
  const answers = entriesOf(rows);
  if (barAt === -1 || answers === null || answers.length !== tabs.length) return null;
  if (!answers.every((entry, at) => names(tabs[at], entry.question))) return null;
  return { answers, warning: answers.some((entry) => entry.answer === UNANSWERED), headed: true };
}
