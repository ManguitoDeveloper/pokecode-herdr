import { visibleText } from "./prompt.js";
import { drawsAsk } from "./reader/utils/antigravity/utils/ask.js";
import { showsCommand } from "./typed-command.js";
import { editDoubt, editRows, namesOnly, sameEdit } from "./typed-edit.js";

/** @import { Harness } from "../../../shared/lib/harness/harness.types.js" */

export const ASK_SETTLE_MS = 2500;
const PICK_TEXT = "Pick an answer, or answer in the terminal.";
const WAITING_TEXT = "Checking this against the chat. The buttons appear in a moment.";
const CALL_ID = /^(step:\d+:)call:(\d+)$/;
const REPLY_CALL_CAP = 200;
const TODO_TOOL = "update_steps";
const PLACELESS =
  "This changes every place in the file with this text. Press f in the terminal to see where.";
const WEAKENS = "Weakens later checks: it stops asking for these";
const WITHHELD = Object.freeze({
  permission: "The “always allow” choices are shortened here. Use the terminal for those.",
  question: "To write your own answer, use the terminal.",
});
const TITLES = Object.freeze({
  Bash: "wants to run:",
  Write: "wants to write a file:",
  Edit: "wants to edit a file:",
});
const UNSEEN =
  /[\u00a0\u00ad\u061c\u115f\u1160\u180e\u2000-\u200a\u202f\u205f\u3000\u3164\uffa0\u{e0000}-\u{e007f}]/gu;

const marked = (text) =>
  visibleText(text).replace(
    UNSEEN,
    (mark) => `‹U+${mark.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}›`
  );

const unanswered = (items) =>
  items.filter(
    (item) => item.type === "tool" && item.running === true && (item.output ?? null) === null
  );

const helping = (items) => items.some((item) => item.type === "agent");

const calls = (item) => item.type === "tool" || item.type === "agent";

const answeredTodo = (item) =>
  item.name === TODO_TOOL &&
  item.input?.plain === true &&
  item.output === "OK" &&
  item.running === false &&
  item.error === false &&
  item.cut === false;

function alone(call, items) {
  const [, reply, place] = CALL_ID.exec(call.id) ?? [];
  if (reply === undefined || items.at(-1) !== call) return false;
  const before = items.filter((item) => item !== call && calls(item) && item.id.startsWith(reply));
  if (before.length !== Number(place) || before.length >= REPLY_CALL_CAP - 1) return false;
  return before.every((item, at) => item.id === `${reply}call:${at}` && answeredTodo(item));
}

const offeredLabels = (prompt) =>
  prompt.options.filter((option) => option.offered).map((option) => option.label);

function sameQuestion(prompt, input) {
  const { questions } = input;
  if (!Array.isArray(questions) || questions.length !== 1) return false;
  const [{ question, options, is_multi_select: several }] = questions;
  if (question !== prompt.question || several === true || !Array.isArray(options)) return false;
  const shown = offeredLabels(prompt);
  if (options.length !== shown.length) return false;
  return options.every((option, at) => (option?.label ?? option) === shown[at]);
}

const fileRows = ({ file_path: path, content }) => [
  path,
  ...content
    .replace(/\n$/, "")
    .split("\n")
    .map((line) => `+  ${line}`),
];

const sameFile = (prompt, { file_path: path, content }) =>
  path === prompt.subject &&
  namesOnly(path) &&
  typeof content === "string" &&
  !drawsAsk(content) &&
  fileRows({ file_path: path, content })
    .map((row) => row.trimEnd())
    .join("\n") === prompt.detail;

const sameCommand = (prompt, command) =>
  typeof command === "string" &&
  !drawsAsk(command) &&
  showsCommand(command, prompt.detail.split("\n"), prompt.width);

const unproven = (input) => (input.plain === true ? null : "beyond");
const astray = (input) => (input.direct === true ? null : "linked");

const RECORDS = Object.freeze({
  Bash: {
    name: "Bash",
    doubt: unproven,
    fits: (prompt, input) => sameCommand(prompt, input.command),
    shown: (input) => input.command,
  },
  Write: {
    name: "Write",
    doubt: (input) => unproven(input) ?? astray(input),
    title: (input) =>
      input.overwrite === false
        ? "wants to create a file:"
        : "wants to write a file, replacing it if it exists:",
    fits: sameFile,
    shown: (input) => fileRows(input).join("\n"),
  },
  Edit: {
    name: "Edit",
    doubt: (input) => editDoubt(input) ?? astray(input),
    fits: sameEdit,
    shown: (input) => editRows(input).join("\n"),
  },
  question: {
    name: "ask_question",
    doubt: unproven,
    fits: sameQuestion,
    shown: () => null,
  },
});

const DOUBTS = Object.freeze({
  several: (name) => `${name} asks more than one thing at once. Answer it in the ${name} terminal.`,
  unread: (name) =>
    `PokeCode can't read all of this, so it can't answer it here. Answer it in the ${name} terminal.`,
  crowded: (name) =>
    `PokeCode can't tell which of ${name}'s calls this asks about. Answer it in the ${name} terminal.`,
  unfollowed: (name) =>
    `PokeCode is not following this chat live, so it can't answer it here. Answer it in the ${name} terminal.`,
  helper: (name) =>
    `A helper is working, and PokeCode can't tell whose question this is. Answer it in the ${name} terminal.`,
  differs: (name) => `This does not match what ${name} asked for. Answer it in the terminal.`,
  beyond: (name) =>
    `${name} asked for more than this card can show. Answer it in the ${name} terminal.`,
  unshowable: (name) =>
    `This change has spaces, line ends or empty text that the screen can't show. Answer it in the ${name} terminal.`,
  linked: (name) =>
    `This path may go through a link, so PokeCode can't answer it here. Answer it in the ${name} terminal.`,
  shortened: (name) => `${name} may be showing only part of this. Answer it in the terminal.`,
  unrecorded: (name) =>
    `PokeCode can't check this against the chat, so it can't answer it here. Answer it in the ${name} terminal.`,
});

function missing(prompt, waiting) {
  if (waiting.length > 0) return "differs";
  return prompt.elided ? "shortened" : "unrecorded";
}

const refused = (doubt) => ({ trusted: false, doubt, detail: null, title: null });

function checked(prompt, waiting, input) {
  const rule = RECORDS[prompt.tool ?? prompt.kind];
  const doubt = rule.doubt?.(input) ?? null;
  if (doubt !== null) return refused(doubt);
  if (!rule.fits(prompt, input)) return refused(missing(prompt, waiting));
  const title = rule.title?.(input) ?? null;
  return { trusted: true, doubt: null, detail: rule.shown(input), title };
}

export function recordOf(prompt, items) {
  if (!prompt.answerable) return refused(prompt.several ? "several" : "unread");
  if (helping(items)) return refused("helper");
  const waiting = unanswered(items);
  const [found] = waiting;
  if (waiting.length > 1 || (found && !alone(found, items))) return refused("crowded");
  const rule = RECORDS[prompt.tool ?? prompt.kind];
  if (found?.name !== rule.name || found.cut === true) return refused(missing(prompt, waiting));
  return checked(prompt, waiting, found.input ?? {});
}

function textOf(name, record, reason) {
  if (reason !== null) return reason;
  return record.trusted ? PICK_TEXT : DOUBTS[record.doubt](name);
}

const offeredPrompt = (prompt) => ({
  ...prompt,
  question: marked(prompt.question),
  detail: marked(prompt.detail),
  options: prompt.options
    .filter((option) => option.offered)
    .map((option) => ({
      ...option,
      label: marked(option.label),
      description: option.weakens ? WEAKENS : "",
    })),
});

const flagsOf = ({ tool, kind, withheld }) => [
  ...(withheld ? [WITHHELD[kind]] : []),
  ...(tool === "Edit" ? [PLACELESS] : []),
];

/**
 * @param {Readonly<Harness>} harness
 * @param {{ items: any[], prompt: any, reason: string | null, live: boolean }} shown
 */
export function typedAsk(harness, { items, prompt, reason, live }) {
  const read = recordOf(prompt, items);
  const record = read.trusted && !live ? refused("unfollowed") : read;
  const choices = record.trusted && reason === null;
  return {
    kind: "terminal",
    title: `${harness.name} ${record.title ?? TITLES[prompt.tool] ?? "needs your answer"}`,
    text: textOf(harness.name, record, reason),
    tool: prompt.tool,
    detail: marked(record.detail ?? prompt.detail),
    flags: choices ? flagsOf(prompt) : [],
    prompt: offeredPrompt(prompt),
    choices,
  };
}

export function settlingAsk(last, card, now = Date.now()) {
  const held = last?.id === card.id ? last : { id: card.id, at: now };
  const waiting = card.choices && now - held.at < ASK_SETTLE_MS;
  const ask = waiting
    ? { ...card, id: `${card.id}:wait`, text: WAITING_TEXT, choices: false, flags: [] }
    : card;
  return { held: { ...held, waiting }, ask };
}
