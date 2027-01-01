import { randomUUID } from "node:crypto";
import { fit } from "./fit.mjs";

const SETTLED_LIMIT = 500;
const DENY_MESSAGE = "The user denied this request.";
const KEEP_PLANNING_MESSAGE = "The user wants to keep planning. Do not start implementing yet.";
const INTERRUPT_MESSAGE = "The user interrupted this request.";
const PLAN_MODES = Object.freeze(["acceptEdits", "default"]);

const KIND_BY_TOOL = Object.freeze({ ExitPlanMode: "plan", AskUserQuestion: "question" });

const DECISIONS_BY_KIND = Object.freeze({
  permission: ["once", "always", "deny"],
  question: ["submit", "deny"],
  plan: ["once", "submit", "deny"],
});

const ANNOTATION_FIELDS = Object.freeze(["preview", "notes"]);
export const ANNOTATIONS_MAX = 16384;

const fail = (message) => ({ error: { code: "bad_args", message } });

const isCut = (chat, ask) => fit({ ev: "ask", chat, ask }).ask.cut === true;

const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

const allow = (input, updatedPermissions) => {
  if (updatedPermissions) return { behavior: "allow", updatedInput: input, updatedPermissions };
  return { behavior: "allow", updatedInput: input };
};

const deny = (message, interrupt = false) => ({ behavior: "deny", message, interrupt });

function localRule(suggestions) {
  const found = (suggestions ?? []).find(
    (item) =>
      item.type === "addRules" && item.destination === "localSettings" && item.behavior === "allow"
  );
  return found ?? null;
}

function alwaysRule(options) {
  if (options.suppressAlwaysAllowRule) return null;
  return localRule(options.suggestions);
}

function describe(id, tool, input, options, rule) {
  return {
    id,
    kind: KIND_BY_TOOL[tool] ?? "permission",
    tool,
    title: options.title ?? null,
    displayName: options.displayName ?? null,
    description: options.description ?? null,
    decisionReason: options.decisionReason ?? null,
    input,
    suggestions: options.suggestions ?? [],
    blockedPath: options.blockedPath ?? null,
    canAlways: rule !== null,
    defaultToNo: options.defaultToNo === true,
  };
}

function questionAnswers(entry, answers) {
  if (!isRecord(answers)) return fail("answers must be an object");
  const known = new Set((entry.input.questions ?? []).map((item) => item.question));
  const merged = {};
  for (const [question, value] of Object.entries(answers)) {
    if (!known.has(question)) return fail(`unknown question ${question}`);
    if (Array.isArray(value) && value.every((part) => typeof part === "string"))
      merged[question] = value.join(", ");
    else if (typeof value === "string") merged[question] = value;
    else return fail(`bad answer for ${question}`);
  }
  return { answers: merged };
}

function annotationFor(question, value) {
  if (!isRecord(value)) return fail(`bad annotation for ${question}`);
  const kept = {};
  for (const [field, text] of Object.entries(value)) {
    if (!ANNOTATION_FIELDS.includes(field)) return fail(`unknown annotation field ${field}`);
    if (typeof text !== "string") return fail(`bad annotation ${field} for ${question}`);
    kept[field] = text;
  }
  return { kept };
}

function previewKnown(item, preview) {
  if (preview === undefined) return true;
  return (item.options ?? []).some((option) => option.preview === preview);
}

function questionAnnotations(entry, annotations) {
  if (annotations === undefined) return {};
  if (!isRecord(annotations)) return fail("annotations must be an object");
  const asked = new Map((entry.input.questions ?? []).map((item) => [item.question, item]));
  const merged = Object.create(null);
  let size = 0;
  for (const [question, value] of Object.entries(annotations)) {
    if (!asked.has(question)) return fail(`unknown question ${question}`);
    const checked = annotationFor(question, value);
    if (checked.error) return checked;
    for (const text of Object.values(checked.kept)) size += text.length;
    if (size > ANNOTATIONS_MAX) return fail("annotations too large");
    if (!previewKnown(asked.get(question), checked.kept.preview))
      return fail(`unknown preview for ${question}`);
    merged[question] = checked.kept;
  }
  if (Object.keys(merged).length === 0) return {};
  return { annotations: merged };
}

const REPLY_BUILDERS = {
  permission: {
    once: (entry) => ({ result: allow(entry.input) }),
    always: (entry) => {
      if (!entry.rule) return { result: allow(entry.input) };
      return { result: allow(entry.input, [entry.rule]) };
    },
    deny: (entry, reply) => ({ result: deny(reply.message ?? DENY_MESSAGE) }),
  },
  question: {
    submit: (entry, reply) => {
      if (typeof reply.response === "string" && reply.response !== "")
        return { result: deny(reply.response) };
      const checked = questionAnswers(entry, reply.answers);
      if (checked.error) return checked;
      const notes = questionAnnotations(entry, reply.annotations);
      if (notes.error) return notes;
      return { result: allow({ ...entry.input, answers: checked.answers, ...notes }) };
    },
    deny: (entry, reply) => ({ result: deny(reply.response ?? reply.message ?? DENY_MESSAGE) }),
  },
  plan: {
    once: (entry, reply) => planApproval(entry, reply),
    submit: (entry, reply) => planApproval(entry, reply),
    deny: (entry, reply) => ({ result: deny(reply.message ?? KEEP_PLANNING_MESSAGE) }),
  },
};

function planApproval(entry, reply) {
  if (reply.mode === undefined) return { result: allow(entry.input) };
  if (!PLAN_MODES.includes(reply.mode)) return fail(`mode ${String(reply.mode)} not allowed`);
  return {
    result: allow(entry.input, [{ type: "setMode", mode: reply.mode, destination: "session" }]),
  };
}

/** @param {{ onAsk?: (...args: any[]) => any, onAsked?: (...args: any[]) => any }} [handlers] */
export function createAsks({ onAsk = () => {}, onAsked = () => {} } = {}) {
  const pending = new Map();
  const settled = new Set();

  function settle(id, result) {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    entry.release();
    settled.add(id);
    if (settled.size > SETTLED_LIMIT) settled.delete(settled.values().next().value);
    entry.resolve(result);
    onAsked(entry.chat, id);
  }

  function request(chat, tool, input, options = {}) {
    const id = options.toolUseID ?? randomUUID();
    if (pending.has(id)) settle(id, deny(INTERRUPT_MESSAGE, true));
    return new Promise((resolve) => {
      const { signal } = options;
      if (signal?.aborted) {
        resolve(deny(INTERRUPT_MESSAGE));
        return;
      }
      const onAbort = () => settle(id, deny(INTERRUPT_MESSAGE));
      signal?.addEventListener("abort", onAbort, { once: true });
      const rule = alwaysRule(options);
      const ask = describe(id, tool, input, options, rule);
      pending.set(id, {
        chat,
        ask,
        input,
        rule,
        resolve,
        release: () => signal?.removeEventListener("abort", onAbort),
      });
      onAsk(chat, ask);
    });
  }

  function answer(chat, reply) {
    const entry = pending.get(reply.ask);
    if (!entry) {
      if (settled.has(reply.ask)) return null;
      return { code: "bad_args", message: "unknown ask" };
    }
    if (entry.chat !== chat) return { code: "bad_args", message: "ask belongs to another chat" };
    const { kind } = entry.ask;
    if (!DECISIONS_BY_KIND[kind].includes(reply.decision)) {
      return {
        code: "bad_args",
        message: `decision ${String(reply.decision)} not allowed for ${kind}`,
      };
    }
    if (reply.decision === "always" && isCut(chat, entry.ask))
      return { code: "bad_args", message: "a request shown cut short cannot be allowed always" };
    const built = REPLY_BUILDERS[kind][reply.decision](entry, reply);
    if (built.error) return built.error;
    settle(reply.ask, built.result);
    return null;
  }

  function cancel(chat, message = INTERRUPT_MESSAGE) {
    const ids = [...pending].filter(([, entry]) => entry.chat === chat).map(([id]) => id);
    for (const id of ids) settle(id, deny(message, true));
    return ids.length;
  }

  function list(chat) {
    return [...pending.values()]
      .filter((entry) => chat === undefined || entry.chat === chat)
      .map((entry) => entry.ask);
  }

  const entries = () =>
    [...pending.values()].map((entry) => ({ chat: entry.chat, ask: entry.ask }));

  return { request, answer, cancel, list, entries, count: (chat) => list(chat).length };
}
