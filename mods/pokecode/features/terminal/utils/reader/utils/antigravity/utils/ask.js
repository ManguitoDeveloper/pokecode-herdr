import { ANTIGRAVITY_CANCEL } from "../antigravity.constants.js";
import { isRule, rowsOf } from "./box.js";
import { askBlock } from "./dialog.js";

const HINT = "  ↑/↓ Navigate";
const OPTION = /^([> ]) (\d{1,2})\. (\S.*)$/;
const QUESTION = /^Question 1\/1: (\S.*)$/;
const PATH_ROW = /^(\/.*\S) {2}\+(\d{1,3})$/;
const DIFF_ROW = /^\s+\d+\s+(\+(?: .*)?)$/;
const EDIT_PATH_ROW = /^(\/.*\S) {2}\+(\d{1,3}) -(\d{1,3})$/;
const EDIT_ROW = /^ +(\d{1,5}) {2}([-+ ])(?: {2}(.*))?$/;
const AUTO_ROW = "  shift+tab to auto-approve file edits";
const SEVERAL = /^Question \d+\/(?!1:)\d+: /;
const SHORTENED =
  /…|⋮|\.\.\.|\[truncated\]|\blines? (?:hidden|omitted)\b|\bmore lines?\b|\+\d+ lines?\b/i;
const CHECKBOX = /^(?:\[.?\]|✓)/;
const WRITE_IN = /^Write-in\b/;
const RUN = Object.freeze({
  header: "Command",
  ask: "Run this command?",
  allow: "Yes, run command",
  deny: "No, cancel",
  shownOf: commandOf,
  only: false,
});
const CREATE = Object.freeze({
  header: "Create file",
  ask: "Allow creation of this file?",
  allow: "Yes, allow creation",
  deny: "No, deny creation",
  shownOf: fileOf,
  only: false,
});
const EDIT = Object.freeze({
  header: "Pending edit",
  ask: "Accept this file edit?",
  allow: "Yes, accept this change",
  deny: "No, reject this change",
  shownOf: editOf,
  only: true,
});
const PERMISSIONS = Object.freeze([RUN, CREATE, EDIT]);
const ALWAYS =
  /^Yes, and always allow (?:in this conversation )?for commands that start with '.+'(?: \(Persist to settings\.json\))?$/;
const REQUEST = "Requesting permission for:";
const PLAIN_ROW = /^[\x20-\x7e\u00a0-\u024f\u2010-\u2027\u20ac]*$/;
const DRAWN_RULE = /─{20}/;
const DRAWN = Object.freeze([REQUEST, ...PERMISSIONS.map((words) => words.ask)]);

export const drawsAsk = (text) =>
  DRAWN_RULE.test(text) || DRAWN.some((words) => text.includes(words));

const lastAt = (rows, fits) => rows.reduce((found, row, at) => (fits(row) ? at : found), -1);

const trimmed = (rows) => {
  const first = rows.findIndex((row) => row !== "");
  if (first === -1) return [];
  return rows.slice(first, lastAt(rows, (row) => row !== "") + 1);
};

function partsOf(screen) {
  const rows = rowsOf(screen);
  if (askBlock(rows) === null || !rows.at(-1).startsWith(ANTIGRAVITY_CANCEL)) return null;
  const rule = lastAt(rows, isRule);
  const body = rows.slice(rule + 1, -1);
  const hint = lastAt(body, (row) => row.startsWith(HINT));
  return {
    header: rows[rule - 1] ?? "",
    width: rows[rule].length,
    body: trimmed(hint === -1 ? body : body.slice(0, hint)),
  };
}

function joined(options, row) {
  const found = OPTION.exec(row);
  if (found !== null) {
    const [, mark, digits, label] = found;
    return [...options, { n: Number(digits), label, selected: mark === ">", rows: 1 }];
  }
  if (options.length === 0) return options;
  const last = options.at(-1);
  const grown = { ...last, label: `${last.label} ${row.trim()}`, rows: last.rows + 1 };
  return [...options.slice(0, -1), grown];
}

function optionsOf(rows) {
  if (!OPTION.test(rows[0] ?? "")) return null;
  const options = rows.reduce(joined, []);
  const numbered = options.every((option, at) => option.n === at + 1);
  const cursors = options.filter((option) => option.selected).length;
  return numbered && cursors === 1 && options.length > 1 ? options : null;
}

const choice = ({ n, label, selected }, extra) => ({
  n,
  label,
  selected,
  description: "",
  role: null,
  offered: true,
  weakens: false,
  ...extra,
});

function permissionChoice(option, words) {
  if (option.label === words.allow || option.label === words.deny) return choice(option);
  if (!ALWAYS.test(option.label)) return null;
  return choice(option, { weakens: true, offered: !SHORTENED.test(option.label) });
}

function commandOf(rows, width) {
  if (rows[0] !== REQUEST) return null;
  const command = trimmed(rows.slice(1));
  if (command.length === 0 || !command[0].startsWith("   ")) return null;
  const detail = [command[0].slice(3), ...command.slice(1)].join("\n");
  return { tool: "Bash", subject: "", detail, width, elided: SHORTENED.test(detail) };
}

const whole = (row, width) => PLAIN_ROW.test(row) && row.length < width - 1;

function fileOf(rows, width) {
  const path = PATH_ROW.exec(rows[0]?.trim() ?? "");
  const diff = trimmed(rows.slice(1));
  if (path === null || diff.length !== Number(path[2])) return null;
  const added = diff.map((row) => (whole(row, width) ? DIFF_ROW.exec(row) : null));
  if (added.includes(null)) return null;
  const detail = [path[1], ...added.map((found) => found[1])].join("\n");
  return { tool: "Write", subject: path[1], detail, elided: false };
}

function hunkOf(found) {
  const [before, after] = [[], []];
  const start = Number(found[0]?.[1]);
  let last = " ";
  for (const [, digits, sign, text = ""] of found) {
    const sides = [sign !== "+" && before, sign !== "-" && after].filter(Boolean);
    const misnumbered = sides.some((side) => Number(digits) !== start + side.length);
    if (misnumbered || (sign === "-" && last === "+")) return null;
    sides.forEach((side) => side.push(text));
    last = sign;
  }
  return { before, after };
}

const signed = (found, sign) => found.filter((row) => row[2] === sign).length;

function editOf(rows, width) {
  const path = EDIT_PATH_ROW.exec(rows[0]?.trim() ?? "");
  if (path === null || rows.at(-1) !== AUTO_ROW || rows.at(-2) !== "") return null;
  const [, subject, added, removed] = path;
  const found = rows.slice(1, -2).map((row) => (whole(row, width) ? EDIT_ROW.exec(row) : null));
  if (found.includes(null)) return null;
  if (signed(found, "+") !== Number(added) || signed(found, "-") !== Number(removed)) return null;
  const hunk = Number(added) + Number(removed) > 0 ? hunkOf(found) : null;
  if (hunk === null) return null;
  const lines = found.map(([, , sign, text = ""]) => `${sign}  ${text}`.trimEnd());
  const detail = [subject, ...lines].join("\n");
  return { tool: "Edit", subject, detail, ...hunk, elided: false };
}

const exactly = (options, { allow, deny }) =>
  options.length === 2 && options[0].label === allow && options[1].label === deny;

function permissionOf({ header, width, body }) {
  const words = PERMISSIONS.find((entry) => entry.header === header);
  if (words === undefined) return null;
  const asked = body.lastIndexOf(words.ask);
  if (asked === -1 || body.filter((row) => row.includes(words.ask)).length > 1) return null;
  const rows = trimmed(body.slice(0, asked));
  const shown = words.shownOf(rows, width);
  const options = optionsOf(body.slice(asked + 1))?.map((entry) => permissionChoice(entry, words));
  if (shown === null || options === undefined || options.includes(null)) return null;
  const has = (label) => options.some((option) => option.label === label);
  if (!has(words.allow) || !has(words.deny)) return null;
  if (words.only && !exactly(options, words)) return null;
  return { kind: "permission", question: words.ask, ...shown, options };
}

function questionOf({ header, body }) {
  if (header !== "Question") return null;
  const asked = QUESTION.exec(body[0] ?? "");
  const found = asked === null ? null : optionsOf(trimmed(body.slice(1)));
  if (found === null || found.some((option) => option.rows > 1 || CHECKBOX.test(option.label)))
    return null;
  const options = found.map((option) => choice(option, { offered: !WRITE_IN.test(option.label) }));
  const detail = asked[1];
  return { kind: "question", question: detail, tool: null, subject: "", detail, options };
}

function unread({ header, body }) {
  return {
    kind: "unread",
    several: header === "Question" && SEVERAL.test(body[0] ?? ""),
    tool: null,
    question: "",
    subject: "",
    detail: body.join("\n"),
    options: [],
  };
}

function promptOf(shape, answerable, raw) {
  const { kind, detail, options } = shape;
  const prompt = {
    elided: false,
    ...shape,
    title: "",
    answerable,
    cursor: options.findIndex((option) => option.selected),
    withheld: options.some((option) => !option.offered),
  };
  const key = JSON.stringify([
    kind,
    prompt.question,
    detail,
    options.map((option) => option.label),
  ]);
  return Object.freeze({ ...prompt, key, raw });
}

export function parseAsk(screen) {
  const parts = partsOf(screen);
  if (parts === null) return null;
  const shape = permissionOf(parts) ?? questionOf(parts);
  const raw = parts.body.join("\n");
  return promptOf(shape ?? unread(parts), shape !== null, raw);
}
