import { basename } from "node:path";
import { CHECK_FAMILY, TEST_FAMILY, commandSegments } from "../../../pokecode-cues.mjs";
import {
  FILE_NAME,
  IMAGE_NAME,
  TESTS_TOPIC,
  about,
  pathWords,
  pictureLine,
  topicOf,
  withTopic,
} from "./topics.mjs";
import { humanise, lowered, trimWord } from "./words.mjs";

const BUILDER = /^(?:[Bb]uild|[Gg]en(?:erate)?|[Mm]ake)(?![a-z])/;
/** @type {[RegExp, string][]} */
const OBJECTS = [
  [/roster/, "the trainers"],
  [/(^|\/)tools\/field\//, "the maps"],
  [/(^|\/)tools\/sprites\//, "the sprites"],
  [/(^|\/)tools\/camps\//, "the camps"],
  [/(^|\/)tools\/iberia\//, "the Iberia maps"],
  [/(^|\/)tools\/b2w2\//, "the Unova maps"],
];

const builtObject = (path, stem) => {
  const known = OBJECTS.find(([pattern]) => pattern.test(lowered(path)));
  if (known) return known[1];
  const rest = humanise(stem.replace(BUILDER, ""));
  return rest ? `the ${rest}` : "";
};

const scriptTopic = (_segment, match) => {
  const path = match[1];
  const topic = topicOf(path);
  if (topic === TESTS_TOPIC) return "Running the tests";
  if (!topic) return "";
  const stem = basename(path).replace(FILE_NAME, "");
  if (BUILDER.test(stem)) return `Building ${builtObject(path, stem) || topic}`;
  return `Running ${topic.replace(/ file$/, " script")}`;
};

const viewedPicture = (segment) =>
  pictureLine(
    pathWords(segment.split(/\s+/).slice(1))
      .filter((word) => IMAGE_NAME.test(word))
      .at(-1)
  );

const redirected = (_segment, match) =>
  about("Changing", trimWord(match[1])) || "Changing the files";

/** @typedef {(segment: string, match: RegExpExecArray) => string} Describe */

/** @type {[RegExp, Describe][]} */
const BASH_FAMILIES = [
  [TEST_FAMILY, () => "Running the tests"],
  [CHECK_FAMILY, () => "Checking the work for mistakes"],
  [
    /^(?:herdr-app\s+shot\b|(?:screencapture|sips|magick|convert|identify|ffmpeg|montage|pngquant)\b|adb\b.*screencap)/i,
    () => "Looking at the result",
  ],
  [
    /^(?:python3?|node|ruby|bash|sh|zsh)\s+(?:-\S+\s+)*(\S+\.(?:py|mjs|cjs|js|ts|sh|rb))\b/i,
    scriptTopic,
  ],
  [
    /^(?:(?:pnpm|npm|yarn|bun)\s+(?:run\s+)?build|make|expo\s+export)\b/i,
    () => "Building the project",
  ],
  [/^(?:sed|perl)\s(?:.*\s)?-[A-Za-z]*i/i, withTopic("Changing", "the files")],
  [/(?:^|\s)>>?\s*(?!&|\/dev\/null)(\S+)/, redirected],
  [/^(?:mv|cp|rm|mkdir|touch|chmod|ln)\b/i, () => "Tidying up the files"],
  [
    /^(?:cat|open|file|stat|ls|identify|qlmanage|display|imgcat)\b.*\.(?:png|jpe?g|gif|webp|svg)\b/i,
    viewedPicture,
  ],
  [/^(?:git|gh)\b/i, () => "Checking the change history"],
  [
    /^(?:cat|sed|head|tail|grep|egrep|rg|ls|find|wc|awk|less|more|tree|stat|file|du|nl|diff|sort|cut|jq|strings|xxd|bat|fd)\b/i,
    withTopic("Looking through", "the files"),
  ],
  [/^(?:curl|wget)\b/i, () => "Looking things up online"],
];

export const bashLine = (command) => {
  const segments = commandSegments(command);
  for (const [pattern, describe] of BASH_FAMILIES) {
    for (const segment of segments) {
      const match = pattern.exec(segment);
      if (match) return describe(segment, match);
    }
  }
  return "";
};
