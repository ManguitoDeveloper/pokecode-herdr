import { unbracketMentions } from "../../../../mentions.js";
import { STATES } from "../../../../screen-state.js";
import { boxOf, promptStarts, rowsOf } from "./box.js";

const QUEUE_MARK = "\u25b8 ";
const QUEUE_TAIL = " (alt+m to send immediately)";

const bare = (text) => unbracketMentions(text).replace(/\s+/g, "");

export function sentRows(screen, text) {
  const box = boxOf(rowsOf(screen));
  if (box === null) return { prompts: 0, echoes: 0 };
  const starts = promptStarts(box);
  const wanted = bare(`> ${text}`);
  const shown = (index) => bare(box.above.slice(index).join(" ")).startsWith(wanted);
  return { prompts: starts.length, echoes: starts.filter(shown).length };
}

const STOPPED_ROWS = [
  "Interrupted · What should Antigravity CLI do instead?",
  "User declined the tool call",
].map((row) => bare(`\u23bf ${row}`));

const BANNER = /Antigravity CLI \d/;
const TYPED = /^> (?!\/)\S/;

export const history = (screen) => (boxOf(rowsOf(screen))?.above ?? []).join("\n").trimEnd();

export function fresh(screen) {
  const above = boxOf(rowsOf(screen))?.above ?? [];
  return above.some((row) => BANNER.test(row)) && !above.some((row) => TYPED.test(row));
}

export function stopped(screen) {
  const above = boxOf(rowsOf(screen))?.above ?? [];
  const from = above.findLastIndex((row) => row.trimStart().startsWith("\u23bf"));
  return from !== -1 && STOPPED_ROWS.includes(bare(above.slice(from).join(" ")));
}

export const boxEmptied = (read) => read.draft?.empty === true;

export const stillHolds = (read, text) =>
  read.draft?.empty === false && bare(read.draft.text) === bare(text);

export function showsQueued(read, screen, text) {
  if (read.state !== STATES.working || !read.queued) return false;
  const above = boxOf(rowsOf(screen)).above;
  const from = above.findLastIndex((row) => row.startsWith(QUEUE_MARK));
  if (from === -1) return false;
  return bare(above.slice(from).join(" ")) === bare(`${QUEUE_MARK}${text}${QUEUE_TAIL}`);
}
