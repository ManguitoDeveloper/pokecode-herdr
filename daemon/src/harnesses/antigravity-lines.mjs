const TOOLS = {
  read_file: ["Read", { file_path: "Path" }],
  write_file: ["Write", { file_path: "Path", content: "Content" }],
  edit_file: ["Edit", { file_path: "Path", old_string: "Target", new_string: "Replacement" }],
  run_command: ["Bash", { command: "CommandLine", description: "toolSummary" }],
};

const MAPPED_NAMES = new Set(Object.values(TOOLS).map(([name]) => String(name).toLowerCase()));
const HIDDEN = /[\p{C}\p{Default_Ignorable_Code_Point}\s\u2800]/gu;

const LABELS = ["toolSummary", "toolAction"];
const ARGS_BY_CHECKED_TOOL = {
  run_command: new Set(["CommandLine", "WaitMsBeforeAsync", ...LABELS]),
  write_file: new Set(["Path", "Content", "Overwrite", ...LABELS]),
  edit_file: new Set(["Path", "Target", "Replacement", ...LABELS]),
};
const TODO_TOOL = "update_steps";
const QUESTION_TOOL = "ask_question";
const QUESTION_ARGS = new Set(["questions", ...LABELS]);
const QUESTION_KEYS = new Set(["question", "options", "is_multi_select"]);

const MAX_SCRUB_DEPTH = 120;

const MESSAGE_HEAD =
  /<SYSTEM_MESSAGE>\n\[Message\] timestamp=\S+ sender=(\S+) priority=\S+ content=/;
const MESSAGE_END = "\n</SYSTEM_MESSAGE>";
const HEADER = /^Created At: .*\n(?:Completed At: (\S+)\n)?/;
const EXIT = /^Command exited with code (\d+)\./m;
const TASK = /task id: (\S+)/i;
const HELPER = /"conversationId":\s*"([0-9a-f-]{36})"/;

export const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export const textOf = (value) => (typeof value === "string" ? value : "");

export const isLine = (line) =>
  isObject(line) && typeof line.type === "string" && Number.isInteger(line.step_index);

function decoded(value) {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

const reserved = (word) => Object.hasOwn(Object.prototype, word);

function scrubbed(value, depth = 0) {
  if (value === null || typeof value !== "object" || depth >= MAX_SCRUB_DEPTH) return value;
  if (Array.isArray(value)) return value.map((entry) => scrubbed(entry, depth + 1));
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !reserved(key))
      .map(([key, entry]) => [key, scrubbed(entry, depth + 1)])
  );
}

const mappedInput = (fields, args) =>
  Object.fromEntries(
    Object.entries(fields)
      .map(([key, given]) => [key, args[given]])
      .filter(([, value]) => typeof value === "string")
  );

const otherInput = (args) =>
  scrubbed(
    Object.fromEntries(
      Object.entries(args).filter(([key, value]) => key !== "plain" && !isObject(value))
    )
  );

const isStep = (step) =>
  isObject(step) &&
  Object.keys(step).sort().join() === "status,title" &&
  typeof step.status === "string" &&
  typeof step.title === "string";

const isStepList = (args) =>
  Object.keys(args).join() === "steps" &&
  Array.isArray(args.steps) &&
  args.steps.length > 0 &&
  args.steps.every(isStep);

const isQuestion = (entry) =>
  isObject(entry) &&
  Object.keys(entry).every((key) => QUESTION_KEYS.has(key)) &&
  typeof entry.question === "string" &&
  Array.isArray(entry.options);

const isQuestionList = (args) =>
  Object.keys(args).every((key) => QUESTION_ARGS.has(key)) &&
  Array.isArray(args.questions) &&
  args.questions.every(isQuestion);

const PLAIN_BY_TOOL = { [TODO_TOOL]: isStepList, [QUESTION_TOOL]: isQuestionList };

const isWait = (wait) => wait === undefined || (Number.isFinite(wait) && wait >= 0);

const onlyKnown = (name, args) =>
  Object.hasOwn(ARGS_BY_CHECKED_TOOL, name) &&
  Object.keys(args).every((key) => ARGS_BY_CHECKED_TOOL[name].has(key)) &&
  [undefined, true, false].includes(args.Overwrite) &&
  isWait(args.WaitMsBeforeAsync);

function knownInput(name, fields, args) {
  const input = mappedInput(fields, args);
  if (name === "write_file" && typeof args.Overwrite === "boolean")
    input.overwrite = args.Overwrite;
  if (onlyKnown(name, args)) input.plain = true;
  return input;
}

function passedInput(name, args) {
  const input = otherInput(args);
  if (Object.hasOwn(PLAIN_BY_TOOL, name) && PLAIN_BY_TOOL[name](args)) input.plain = true;
  return input;
}

export function toolCall(call, encoded) {
  const given = isObject(call?.args) ? call.args : {};
  const args = encoded
    ? Object.fromEntries(Object.entries(given).map(([key, value]) => [key, decoded(value)]))
    : given;
  const name = textOf(call?.name);
  if (Object.hasOwn(TOOLS, name)) {
    const [known, fields] = TOOLS[name];
    return { name: known, input: knownInput(name, fields, args) };
  }
  const taken = reserved(name) || MAPPED_NAMES.has(name.replace(HIDDEN, "").toLowerCase());
  return { name: taken ? `tool ${name}` : name, input: passedInput(name, args) };
}

function between(text, name, from = 0) {
  const open = `<${name}>`;
  const close = `</${name}>`;
  const at = text.indexOf(open, from);
  const end = at === -1 ? -1 : text.indexOf(close, at + open.length);
  return end === -1
    ? null
    : { at, body: text.slice(at + open.length, end), next: end + close.length };
}

function withoutBlocks(text, name) {
  const kept = [];
  let from = 0;
  for (let found = between(text, name); found; found = between(text, name, from)) {
    kept.push(text.slice(from, found.at));
    from = found.next;
  }
  return kept.join("") + text.slice(from);
}

export function userText(content) {
  const text = textOf(content);
  const request = between(text, "USER_REQUEST");
  return (request?.body ?? withoutBlocks(text, "ADDITIONAL_METADATA")).trim();
}

export function systemMessage(content) {
  const text = textOf(content);
  const head = MESSAGE_HEAD.exec(text);
  if (!head) return null;
  const start = head.index + head[0].length;
  const end = text.lastIndexOf(MESSAGE_END);
  return end < start ? null : { sender: head[1], text: text.slice(start, end).trim() };
}

export const exitCodeOf = (text) => {
  const found = EXIT.exec(text);
  return found ? Number(found[1]) : null;
};

export const taskOf = (text) => TASK.exec(textOf(text))?.[1] ?? null;

export const helperOf = (text) => HELPER.exec(text)?.[1] ?? null;

export const failedExit = (code) => code !== null && code !== 0;

export function resultOf(line, name) {
  const content = textOf(line.content);
  const header = HEADER.exec(content);
  const body = content.slice(header?.[0].length ?? 0);
  const given = Number.isInteger(line.exit_code) ? line.exit_code : null;
  const code = name === "Bash" ? (given ?? exitCodeOf(body.split("\n", 1)[0])) : null;
  return {
    body,
    running: line.status === "RUNNING",
    failed: line.status === "ERROR" || textOf(line.error) !== "" || failedExit(code),
    endedAt: Date.parse(header?.[1] ?? line.created_at),
  };
}
