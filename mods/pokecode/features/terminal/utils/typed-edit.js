import { drawsAsk } from "./reader/utils/antigravity/utils/ask.js";

const marked = (sign, text) => text.split("\n").map((line) => `${sign}  ${line}`);

export const editRows = ({ file_path: path, old_string: before, new_string: after }) => [
  path,
  ...marked("-", before),
  ...marked("+", after),
];

const texts = ({ old_string: before, new_string: after }) =>
  typeof before === "string" && typeof after === "string";

const whole = (text) =>
  text !== "" && !text.endsWith("\n") && text.split("\n").every((line) => line === line.trimEnd());

const squeezed = (text) => text.replace(/\s/g, "");

export const namesOnly = (path) =>
  typeof path === "string" &&
  path
    .replace(/^\//, "")
    .split("/")
    .every((part) => !["", ".", ".."].includes(part));

export function editDoubt(input) {
  if (input.plain !== true) return "beyond";
  if (!texts(input)) return null;
  const { old_string: before, new_string: after } = input;
  const shows = whole(before) && whole(after) && squeezed(before) !== squeezed(after);
  return shows ? null : "unshowable";
}

const reads = (lines, text) => lines.join("\n") === text;

export const sameEdit = (prompt, input) =>
  input.file_path === prompt.subject &&
  namesOnly(input.file_path) &&
  texts(input) &&
  !drawsAsk(input.old_string) &&
  !drawsAsk(input.new_string) &&
  reads(prompt.before, input.old_string) &&
  reads(prompt.after, input.new_string);
