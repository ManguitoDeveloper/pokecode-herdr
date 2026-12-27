import { basename, dirname } from "node:path";
import { clip } from "../../../pokecode-cues.mjs";
import { redact } from "../redact.mjs";
import {
  EXTENSION,
  FLAG_WORD,
  PATH_WORD,
  QUOTED_WORD,
  humanise,
  lowered,
  trimWord,
} from "./words.mjs";

export const FILE_NAME = /\.[^.]+$/;
export const IMAGE_NAME = /\.(?:png|jpe?g|gif|webp|svg)$/i;
const BARE_NAMES = new Set(["index", "main", "mod", "init", "__init__"]);
/** @type {[RegExp, string][]} */
const PICTURE_LINES = [
  [/compare|before|after|diff/i, "Comparing before and after pictures"],
  [/shot|screen/i, "Looking at a screenshot"],
];

export const TESTS_TOPIC = "the tests";

/** @type {[RegExp, string][]} */
const TOPICS = [
  [
    /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[a-z]+$|(^|\/)test_|_test\.[a-z]+$/,
    TESTS_TOPIC,
  ],
  [/(^|\/)tools\/field\//, "the map generator"],
  [/(^|\/)tools\/sprites\/roster\./, "the trainer importer"],
  [/(^|\/)tools\/sprites\//, "the sprite tools"],
  [/(^|\/)tools\/camps\//, "the camp editor"],
  [/(^|\/)tools\/iberia\//, "the Iberia map importer"],
  [/(^|\/)tools\/b2w2\//, "the Unova map importer"],
  [/(^|\/)\.claude\/scripts\/test-slot\./, "the test runner"],
  [/(^|\/)\.claude\/scripts\/lane\./, "the work lanes"],
  [/(^|\/)trainermenu\./, "the trainer menu"],
  [/(^|\/)mapmenu\./, "the map menu"],
  [/(^|\/)dialog\./, "the dialog box"],
  [/(^|\/)callout\./, "the speech bubbles"],
  [/(^|\/)(sprites?|art)\//, "the artwork"],
  [/(^|\/)build(\/|$)/, "the build results"],
  [/(^|\/)\.claude\/agents\//, "a helper's instructions"],
  [/(^|\/)\.claude\/hooks\//, "the automatic hooks"],
  [/(^|\/)\.claude\/plans\//, "the plan"],
  [/(^|\/)\.claude\/human-plan\//, "the plan summary"],
  [/(^|\/)package\.json$/, "the project settings"],
  [/(^|\/)(locales?|i18n)\//, "the translations"],
  [/(^|\/)(migrations?|schema)\/|\.sql$|schema\.prisma$/, "the database"],
  [/(^|\/)src\/?$/, "the code"],
  [/(^|\/)src\/pages\//, "a screen"],
  [/(^|\/)src\/components\//, "a shared component"],
];

export const topicOf = (path) => {
  const full = clip(path);
  const name = basename(full);
  if (!name || redact(name) !== name) return "";
  const rule = TOPICS.find(([pattern]) => pattern.test(lowered(full)));
  if (rule) return rule[1];
  const isFile = FILE_NAME.test(name);
  const stem = name.replace(FILE_NAME, "") || name;
  const words = humanise(BARE_NAMES.has(lowered(stem)) ? basename(dirname(full)) : stem);
  if (!words) return "";
  return `the ${words} ${isFile ? "file" : "folder"}`;
};

export const pictureLine = (path) => {
  const name = basename(String(path ?? ""));
  if (!IMAGE_NAME.test(name)) return "";
  return PICTURE_LINES.find(([pattern]) => pattern.test(name))?.[1] ?? "Looking at the pictures";
};

export const about = (verb, path) => {
  const topic = topicOf(path);
  return topic ? `${verb} ${topic}` : "";
};

export const pathWords = (words) =>
  words
    .filter((word) => !QUOTED_WORD.test(word) && !FLAG_WORD.test(word) && !/[<>]/.test(word))
    .map(trimWord)
    .filter((word) => PATH_WORD.test(word) || EXTENSION.test(word));

const lastTopic = (words) => pathWords(words).map(topicOf).filter(Boolean).at(-1) ?? "";

export const withTopic = (verb, fallback) => (segment) =>
  `${verb} ${lastTopic(segment.split(/\s+/).slice(1)) || fallback}`;
