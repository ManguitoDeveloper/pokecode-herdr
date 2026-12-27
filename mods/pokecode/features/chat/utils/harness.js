import {
  DEFAULT_ID,
  capable,
  harnessOf,
  harnessOfRecord,
} from "../../../shared/lib/harness/harness.js";
import { stripHidden } from "../../../shared/utils/file-names.js";

/** @import { Harness } from "../../../shared/lib/harness/harness.types.js" */

const QUESTION_LIMIT = 400;
const OPTION_LIMIT = 160;
const QUESTIONS_SHOWN = 4;
const OPTIONS_SHOWN = 8;

/** @param {{ chip?: { harness?: string } | null }} view */
export function harnessIn(view) {
  return harnessOfRecord(view.chip);
}

/** @param {Readonly<Harness>} harness */
export function canType(harness) {
  return capable(harness, "compose");
}

/** @param {Readonly<Harness>} harness */
export function canStop(harness) {
  return capable(harness, "stop");
}

const NO_RECORD_MS = 60000;

export function awaitsEcho(view, item, now) {
  if (item.pending !== true || harnessIn(view).id === DEFAULT_ID || !view.terminal) return false;
  if (view.terminal.ref) return true;
  return view.terminal.status !== "done" && now - item.at < NO_RECORD_MS;
}

/** @param {Readonly<Harness>} harness */
export function canAnswer(harness) {
  return capable(harness, "answer");
}

export function offersReader(link, id) {
  if (id === DEFAULT_ID) return true;
  return link?.state?.hello?.harnesses?.includes(id) === true;
}

/** @param {string} id */
export function elsewhereText(id) {
  const { name } = harnessOf(id);
  if (name === "") return "Type in the terminal";
  return `Type in the ${name} terminal`;
}

/** @param {Readonly<Harness>} harness */
export function askingText(harness) {
  return `${harness.name} is asking something. Answer it in the ${harness.name} terminal`;
}

/** @param {string} id */
export function unreadableText(id) {
  return `The chat engine cannot read ${harnessOf(id).name || "these"} chats yet. Restart it.`;
}

function cleaned(text, limit) {
  if (typeof text !== "string") return "";
  return stripHidden(text.replace(/\s+/g, " ")).trim().slice(0, limit);
}

function questionOf(entry) {
  const options = Array.isArray(entry?.options) ? entry.options : [];
  return {
    question: cleaned(entry?.question, QUESTION_LIMIT),
    multiSelect: entry?.is_multi_select === true,
    options: options
      .slice(0, OPTIONS_SHOWN)
      .map((option) => ({ label: cleaned(option?.label ?? option, OPTION_LIMIT) })),
  };
}

/** @param {Readonly<Harness>} harness */
export function readonlyAsk(harness, items) {
  const item = items.findLast(
    (entry) =>
      entry.type === "tool" && entry.running === true && harness.askTools.includes(entry.name)
  );
  if (item === undefined) return null;
  const questions = Array.isArray(item.input?.questions) ? item.input.questions : [];
  return {
    kind: "readonly",
    id: `readonly-ask:${item.id}`,
    title: `${harness.name} needs your answer`,
    text: `Answer it in the ${harness.name} terminal`,
    input: { questions: questions.slice(0, QUESTIONS_SHOWN).map(questionOf) },
  };
}
