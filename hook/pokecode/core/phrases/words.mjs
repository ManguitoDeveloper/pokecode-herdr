import { ASSIGNMENT, clip } from "../../../pokecode-cues.mjs";
import { isSecretLabel, redact } from "../redact.mjs";
import { REDACTED } from "../secret-rules.mjs";
import { plainLines } from "../text.mjs";
import { FILLER, IRREGULAR_ING, SURE_COMMANDS, VERBS } from "./vocabulary.mjs";

const LINE_MAX_CHARS = 140;
const NARRATION_MIN_WORDS = 2;
const LOOSE_COMMANDS = ["find", "head", "tail", "echo"];
const RUN_VERB = /^(?:run|running|execute|executing|use|using)$/i;
const CONNECTOR = /^(?:to|and|on|for|with|in)$/i;
const DANGLING = /^(?:to|and|on|for|with|in|of|the|a|an|or)$/i;
const SURE_COMMAND = new RegExp(`(?<![\\w-])(?:${SURE_COMMANDS.join("|")})(?![\\w-])`, "i");
const TOOL_TAIL = new RegExp(
  `\\s+(?:with|using|via|through)\\s+(?:${SURE_COMMANDS.join("|")})(?![\\w-]).*$`,
  "i"
);
const CODE_SPAN = /(`{1,3})[^`]*\1/g;
const PREPOSITION = /^(?:with|in|at|on|from|into|of|using|via)$/i;
export const PATH_WORD = /\/|^~|^\.{1,2}$/;
export const EXTENSION = /^[\w-][\w.-]*\.[A-Za-z][A-Za-z0-9]{0,4}$/;
const EXTENSION_LEAK = /\w\.[A-Za-z][A-Za-z0-9]{0,4}\b/;
export const FLAG_WORD = /^--?[A-Za-z]/;
const RANGE_WORD = /^\d+[,:-]\d+\w*$/;
export const QUOTED_WORD = /^["']/;

export const lowered = (word) => word.toLowerCase();
export const trimWord = (word) => word.replace(/^["'([]+|["'),.;:!?\]]+$/g, "");
const isNoise = (word) => {
  const bare = trimWord(word);
  return (
    FLAG_WORD.test(bare) ||
    PATH_WORD.test(bare) ||
    EXTENSION.test(bare) ||
    ASSIGNMENT.test(bare) ||
    RANGE_WORD.test(bare)
  );
};
const leaks = (line) => SURE_COMMAND.test(line) || line.includes("/") || EXTENSION_LEAK.test(line);
export const firstUsable = (...lines) => lines.find((line) => line && !leaks(line)) ?? "";
const hidesNext = (inner) => redact(`${inner} Zz9zzzzz`).includes(REDACTED);
const withoutCode = (span) => {
  const inner = span.slice(1, -1);
  return isSecretLabel(span) || hidesNext(inner) ? inner : " / ";
};
const plainWords = (text) =>
  plainLines(clip(text).replace(CODE_SPAN, withoutCode)).join(" ").split(" ").filter(Boolean);
const tidy = (line) => {
  const trimmed = line.replace(/[\s.:;,!]+$/, "").trim();
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
};

const ing = (verb) => {
  if (IRREGULAR_ING[verb]) return IRREGULAR_ING[verb];
  if (/ie$/.test(verb)) return `${verb.slice(0, -2)}ying`;
  if (/[^e]e$/.test(verb)) return `${verb.slice(0, -1)}ing`;
  if (/^[^aeiou]*[aeiou][^aeiouwxy]$/.test(verb)) return `${verb}${verb.at(-1)}ing`;
  return `${verb}ing`;
};

const gerund = (words) => {
  const [first = "", ...rest] = words;
  return [VERBS.has(lowered(first)) ? ing(lowered(first)) : first, ...rest].join(" ");
};

const commandOpener = (words) => {
  const lead = RUN_VERB.test(words[0] ?? "") ? 1 : 0;
  const word = lowered(words[lead] ?? "");
  const loose = LOOSE_COMMANDS.includes(word) && isNoise(words[lead + 1] ?? "");
  return SURE_COMMANDS.includes(word) || loose ? lead + 1 : 0;
};

const withoutNoise = (words) => {
  const kept = [];
  for (const word of words) {
    if (!isNoise(word)) {
      kept.push(word);
      continue;
    }
    if (PREPOSITION.test(kept.at(-1) ?? "")) kept.pop();
  }
  return kept;
};

const withoutDangling = (words) => {
  const end = words.findLastIndex((word) => !DANGLING.test(word));
  return words.slice(0, end + 1);
};

const isThin = (words) =>
  FILLER.has(lowered(words[0] ?? "")) || !words.slice(1).some((word) => !FILLER.has(lowered(word)));

export const described = (description) => {
  const words = plainWords(description);
  const opener = commandOpener(words);
  let kept = withoutNoise(words.slice(opener));
  while (opener && CONNECTOR.test(kept[0] ?? "")) kept = kept.slice(1);
  kept = withoutDangling(kept.join(" ").replace(TOOL_TAIL, "").split(" ").filter(Boolean));
  if (isThin(kept)) return "";
  return tidy(gerund(kept));
};

const firstSentence = (line) => {
  if (line.length <= LINE_MAX_CHARS) return line;
  return /^.+?[.!?](?=\s|$)/.exec(line)?.[0] ?? "";
};

export const narrated = (text) => {
  const result = tidy(firstSentence(withoutDangling(withoutNoise(plainWords(text))).join(" ")));
  if (result.split(" ").length < NARRATION_MIN_WORDS || result.length > LINE_MAX_CHARS) return "";
  return result;
};

export const humanise = (name) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .toLowerCase();
