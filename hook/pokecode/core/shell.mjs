import { statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { clip } from "../../pokecode-cues.mjs";
import { bindingOf, withBinding } from "./binding.mjs";
import { changePointer } from "./pointer.mjs";
import { onlyReads } from "./readonly.mjs";

const CHANGED_WITHIN_MS = 10 * 1000;
const COMMAND_LIMIT = 20_000;
const FOLDERS_MAX = 5;
const NAMES_MAX = 20;
const QUOTED = /"([^"\n]*)"|'([^'\n]*)'/g;
const SEPARATORS = /[\s"'`;|&<>()=]+/;
const CD = /(?:^|[;&|(\n])[ \t]*cd[ \t]+(?:"([^"\n]*)"|'([^'\n]*)'|([^\s"';&|<>()]+))/g;
const TOPIC_FOLDER = /(?:plans|human-plan)\//;
const GLOB = /[*?{[]/;

const resolved = (word, folder) => {
  if (isAbsolute(word) || word.startsWith("~/")) return word;
  return folder ? join(folder, word) : "";
};

const foldersOf = (command, cwd) => {
  const folders = [cwd];
  for (const [, double, single, bare] of command.matchAll(CD)) {
    if (folders.length >= FOLDERS_MAX) break;
    folders.push(resolved(double ?? single ?? bare, folders.at(-1)));
  }
  return folders.filter(Boolean);
};

const mayBeTopic = (word) => word.endsWith(".md") && TOPIC_FOLDER.test(word);

const namesIn = (command) => {
  const quoted = [...command.matchAll(QUOTED)].map(([, double, single]) => double ?? single);
  const words = [...quoted, ...command.split(SEPARATORS)];
  const named = words.filter((word) => mayBeTopic(word) && !GLOB.test(word));
  return [...new Set(named)];
};

const namedBy = (event) => {
  const command = clip(event.input.command, COMMAND_LIMIT);
  const names = namesIn(command);
  if (names.length === 0 || names.length > NAMES_MAX) return [];
  const folders = foldersOf(command, event.cwd);
  const found = names.flatMap((name) =>
    (folders.length > 0 ? folders : [null]).map((folder) => bindingOf(resolved(name, folder)))
  );
  return found.filter(Boolean);
};

const hasJustChanged = ({ path }) => {
  try {
    const stat = statSync(path);
    return stat.isFile() && Math.abs(Date.now() - stat.mtimeMs) <= CHANGED_WITHIN_MS;
  } catch {
    return false;
  }
};

export const bindShell = (event) => {
  if (event.tool !== "shell" || event.agentId) return;
  if (onlyReads(event.input.command, COMMAND_LIMIT)) return;
  const named = namedBy(event);
  if (new Set(named.map((binding) => binding.topic)).size !== 1) return;
  const changed = named.filter(hasJustChanged);
  if (changed.length === 0) return;
  const at = Date.now();
  changePointer(event, (pointer) => {
    const next = changed.reduce(
      (known, binding) => withBinding(known, binding, { by: "write", at }) ?? known,
      pointer
    );
    return next === pointer ? null : next;
  });
};
