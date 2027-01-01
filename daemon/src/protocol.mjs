export const PROTOCOL_VERSION = 1;

export const OPS = Object.freeze([
  "prove",
  "hello",
  "list",
  "open",
  "bind",
  "watch",
  "unwatch",
  "more",
  "send",
  "bash",
  "interrupt",
  "dequeue",
  "answer",
  "hold",
  "presence",
  "withdraw",
  "model",
  "effort",
  "mode",
  "commands",
  "models",
  "history",
  "prompts",
  "rename",
  "pin",
  "seen",
  "close",
  "release",
  "context",
  "tail",
  "untail",
  "usage",
  "watchUsage",
  "shutdown",
]);

export const EVENTS = Object.freeze([
  "proof",
  "hello",
  "ok",
  "err",
  "status",
  "snapshot",
  "page",
  "item",
  "patch",
  "delta",
  "ask",
  "asked",
  "held",
  "activity",
  "suggest",
  "account",
  "limits",
  "usage",
  "quota",
  "notice",
  "queue",
]);

export const ITEM_KINDS = Object.freeze([
  "user",
  "text",
  "thinking",
  "tool",
  "agent",
  "shell",
  "command",
  "compact",
  "reset",
  "queued",
  "error",
]);

export const STATUSES = Object.freeze([
  "starting",
  "idle",
  "working",
  "blocked",
  "done",
  "error",
  "closed",
  "terminal",
]);

const LIMIT_SOURCES = Object.freeze(["usage", "event", "screen"]);

const DECISIONS = Object.freeze(["once", "always", "deny", "submit"]);

export const ACTIVITY_OPS = Object.freeze(["write", "edit", "delete", "move"]);

export const TAIL_KINDS = Object.freeze(["helper", "lead"]);

export const ERROR_CODES = Object.freeze([
  "unknown_op",
  "bad_args",
  "bad_token",
  "hello_timeout",
  "too_large",
  "path",
  "no_chat",
  "busy",
  "engine",
]);

const ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

export const LIMITS = Object.freeze({
  LINE_BYTES: 1048576,
  TOOL_OUTPUT_BYTES: 20480,
  SHELL_OUTPUT_BYTES: 30720,
  HELLO_MS: 2000,
  MAX_TAILS: 4,
  MAX_FILES: 200,
  MAX_COMMANDS: 100,
  POOL: 8,
});

const TOOL_SUMMARY_FIELDS = Object.freeze({
  Bash: ["description", "command"],
  Read: ["file_path"],
  Write: ["file_path"],
  Edit: ["file_path"],
  MultiEdit: ["file_path"],
  NotebookEdit: ["notebook_path"],
  Grep: ["pattern"],
  Glob: ["pattern"],
  WebFetch: ["url"],
  WebSearch: ["query"],
  Task: ["description"],
});

export const CHAT_SUMMARY_FIELDS = Object.freeze([
  "chat",
  "session",
  "cwd",
  "space",
  "tab",
  "title",
  "state",
  "model",
  "effort",
  "mode",
  "pinned",
  "unread",
  "updated",
  "tokens",
]);

export const TOKEN_FIELDS = Object.freeze(["input", "output", "cacheRead", "cacheWrite", "total"]);

const OP_SHAPES = {
  prove: { required: { nonce: "string" } },
  hello: {
    required: { v: "number", token: "string", client: "string" },
    optional: { nonce: "string" },
  },
  list: { optional: { from: "number" } },
  open: { required: { cwd: "string" }, optional: { chat: "id", resume: "id", title: "string" } },
  bind: { required: { chat: "string", tab: "string" } },
  watch: { required: { chat: "string" }, optional: { turns: "number" } },
  unwatch: { required: { chat: "string" } },
  more: { required: { chat: "string", before: "string", turns: "number" } },
  send: {
    required: { chat: "string", text: "string" },
    optional: { images: "array", files: "array", id: "id" },
  },
  bash: { required: { chat: "string", command: "string" } },
  interrupt: { required: { chat: "string" } },
  dequeue: { required: { chat: "string", id: "string" } },
  answer: {
    required: { chat: "string", ask: "string", decision: DECISIONS },
    optional: {
      message: "string",
      answers: "object",
      annotations: "object",
      response: "string",
      mode: "string",
    },
  },
  hold: {
    required: { event: "string", tool: "string", session: "string", input: "object" },
    optional: { pane: "string", tab: "string" },
  },
  presence: { required: { open: "boolean", front: "boolean" }, optional: { terminals: "array" } },
  withdraw: { required: { session: "string" }, optional: { tool: "string", input: "object" } },
  model: { required: { chat: "string", model: "string" } },
  effort: { required: { chat: "string", level: "string" } },
  mode: { required: { chat: "string", mode: "string" } },
  commands: { oneOf: ["chat", "cwd"], optional: { chat: "string", cwd: "string" } },
  models: {
    oneOf: ["chat", "cwd"],
    optional: { chat: "string", cwd: "string", harness: "string" },
  },
  history: { required: { cwd: "string" }, optional: { project: "string", harness: "string" } },
  prompts: { required: { cwd: "string" }, optional: { sources: "array" } },
  rename: { required: { chat: "string", title: "string" } },
  pin: { required: { chat: "string", pinned: "boolean" } },
  seen: { required: { chat: "string" } },
  close: { required: { chat: "string" } },
  release: { required: { chat: "string" } },
  context: { required: { chat: "string" } },
  tail: {
    required: { key: "string", path: "string", kind: TAIL_KINDS, cwd: "string" },
    optional: { turns: "number", harness: "string" },
  },
  untail: { required: { key: "string" } },
  usage: {},
  watchUsage: { required: { on: "boolean" }, optional: { page: "boolean", harness: "string" } },
  shutdown: {},
};

export const EVENT_SHAPES = {
  proof: { required: { proof: "string" } },
  hello: {
    required: {
      v: "number",
      daemon: "string",
      sdk: "string",
      claude: "string",
      account: "object",
      chats: "array",
      limits: "object?",
    },
    optional: { proof: "string", harnesses: "array", moreChats: "boolean", next: "number" },
  },
  ok: { required: { req: "number" } },
  err: {
    required: { code: ERROR_CODES, message: "string" },
    optional: {
      req: "number",
      reason: "string",
      where: ["herdr", "outside", "engine"],
      terminal: "string",
      chat: "string",
    },
  },
  status: {
    required: {
      chat: "string",
      state: STATUSES,
      title: "string",
      model: "string?",
      effort: "string?",
      mode: "string?",
      cwd: "string",
      session: "string?",
      unread: "boolean",
      pinned: "boolean",
      working: "object?",
      queued: "number",
      tokens: "object",
    },
    optional: { lost: "object", background: "number", space: "string", tab: "string" },
  },
  snapshot: {
    required: { chat: "string", items: "array", more: "boolean" },
    optional: { readOnly: "boolean" },
  },
  page: { required: { chat: "string", items: "array", more: "boolean" } },
  item: { required: { chat: "string", item: "object" } },
  patch: { required: { chat: "string", id: "string", fields: "object" } },
  delta: { required: { chat: "string", id: "string", text: "string" } },
  ask: { required: { chat: "string", ask: "object" } },
  asked: {
    required: { chat: "string", id: "string" },
    optional: { why: "string", by: ["you", "other"] },
  },
  held: { required: { req: "number", chat: "string", ask: "string", ms: "number" } },
  activity: { required: { chat: "string", activity: "object" } },
  suggest: { required: { chat: "string", text: "string" } },
  account: { required: { account: "object" } },
  limits: {
    required: { five_hour: "object", seven_day: "object", status: "string", at: "number" },
    optional: {
      account: "string?",
      source: LIMIT_SOURCES,
      asOf: "number",
      subscription: "string?",
      others: "array",
    },
  },
  usage: { required: { days: "array", chats: "object", indexing: "object?", at: "number" } },
  quota: {
    required: { harness: "string", windows: "array", status: "string", at: "number" },
    optional: { asOf: "number" },
  },
  notice: { required: { level: "string", text: "string" }, optional: { chat: "string" } },
  queue: { required: { chat: "string", queued: "array" } },
};

const ITEM_SHAPES = {
  user: { id: "string", text: "string", images: "array", files: "array", at: "number" },
  text: { id: "string", md: "string", at: "number", open: "boolean" },
  thinking: { id: "string", ms: "number?", tokens: "number?", live: "boolean" },
  tool: {
    id: "string",
    name: "string",
    summary: "string",
    input: "object",
    output: "string?",
    error: "boolean",
    running: "boolean",
    ms: "number?",
    cut: "boolean",
    at: "number",
  },
  agent: {
    id: "string",
    kind: "string?",
    description: "string",
    running: "boolean",
    last: "string?",
  },
  shell: {
    id: "string",
    command: "string",
    stdout: "string",
    stderr: "string",
    code: "number?",
    running: "boolean",
    cut: "boolean",
  },
  command: { id: "string", name: "string", args: "string", output: "string" },
  compact: { id: "string", pre: "number", post: "number" },
  reset: { id: "string" },
  queued: { id: "string", text: "string" },
  error: { id: "string", kind: "string", text: "string" },
};

export const isId = (value) =>
  typeof value === "string" && ID_PATTERN.test(value) && value !== "__proto__";

function typeOf(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function fits(value, rule) {
  if (Array.isArray(rule)) return rule.includes(value);
  if (rule === "id") return isId(value);
  if (rule.endsWith("?")) return value === null || fits(value, rule.slice(0, -1));
  return typeOf(value) === rule;
}

function problems(fields, shape) {
  const found = [];
  for (const [name, rule] of Object.entries(shape)) {
    if (!(name in fields)) found.push(`missing ${name}`);
    else if (!fits(fields[name], rule)) found.push(`bad ${name}`);
  }
  return found;
}

function optionalProblems(fields, shape) {
  return Object.entries(shape)
    .filter(([name, rule]) => name in fields && !fits(fields[name], rule))
    .map(([name]) => `bad ${name}`);
}

function checkShape(message, shape) {
  const found = [
    ...problems(message, shape.required ?? {}),
    ...optionalProblems(message, shape.optional ?? {}),
  ];
  if (shape.oneOf && !shape.oneOf.some((name) => name in message))
    found.push(`needs one of ${shape.oneOf.join(", ")}`);
  if ("req" in message && typeOf(message.req) !== "number") found.push("bad req");
  return found;
}

export function validateOp(message) {
  if (typeOf(message) !== "object") return { code: "bad_args", message: "not an object" };
  const shape = OP_SHAPES[message.op];
  if (!shape) return { code: "unknown_op", message: `unknown op ${String(message.op)}` };
  const found = checkShape(message, shape);
  if (found.length > 0) return { code: "bad_args", message: found.join("; ") };
  return null;
}

export function validateEvent(message) {
  if (typeOf(message) !== "object") return { code: "bad_args", message: "not an object" };
  const shape = EVENT_SHAPES[message.ev];
  if (!shape) return { code: "unknown_op", message: `unknown event ${String(message.ev)}` };
  const found = checkShape(message, shape);
  if (found.length > 0) return { code: "bad_args", message: found.join("; ") };
  return null;
}

export function validateItem(item) {
  if (typeOf(item) !== "object") return { code: "bad_args", message: "not an object" };
  const shape = ITEM_SHAPES[item.type];
  if (!shape) return { code: "bad_args", message: `unknown type ${String(item.type)}` };
  const found = problems(item, shape);
  if (found.length > 0) return { code: "bad_args", message: found.join("; ") };
  return null;
}

export function toolSummary(name, input) {
  const fields = TOOL_SUMMARY_FIELDS[name] ?? [];
  for (const field of fields) {
    const value = input?.[field];
    if (typeof value === "string" && value.trim() !== "") return value.split("\n")[0].slice(0, 160);
  }
  return "";
}
