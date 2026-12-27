import { stripHidden } from "../../../shared/utils/file-names.js";

const CONTROL = /[^\P{Cc}\t\n]/gu;
const COMMAND = /^\s*(?:!|\/[^\s/]*(?:\s|$))/;

export const cleanTyped = (text) => String(text).replace(/\r\n?/g, "\n").replace(CONTROL, "");

export const isCommand = (text) =>
  [text, stripHidden(text)].some((seen) => COMMAND.test(seen.trimStart()));

const LINE = /^\/([a-z][a-z-]*)(?: ([^\n]*))?$/;

export function allowedCommand(text, commands = []) {
  if (stripHidden(text) !== text) return false;
  const found = LINE.exec(text);
  if (found === null) return false;
  const command = commands.find((entry) => entry.name === found[1]);
  if (command === undefined) return false;
  return found[2] === undefined || command.argumentHint !== "";
}
