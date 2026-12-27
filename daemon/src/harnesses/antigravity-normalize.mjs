import { cutText, firstLine, userItem } from "../normalize.mjs";
import { LIMITS } from "../protocol.mjs";
import { callId, createCallQueue } from "./antigravity-calls.mjs";
import { callItem, elapsed, sameCall, toolFields, unreadItem } from "./antigravity-items.mjs";
import {
  exitCodeOf,
  failedExit,
  helperOf,
  isLine,
  isObject,
  resultOf,
  systemMessage,
  textOf,
  taskOf,
  userText,
} from "./antigravity-lines.mjs";

const MAX_ITEMS = 5000;
const MAX_UNKNOWN = 100;
const MAX_CALLS = 200;
const OTHER_KIND = "other";
const ITEM_STEP = /^step:(\d+)/;
export const UNREAD_LINE = "UNREADABLE_LINE";

const idOf = (step) => `step:${step}`;

/** @param {{ items?: any[], encoded?: boolean, onUnknown?: (kind: string) => void, now?: () => number }} [options] */
export function createAntigravityNormalizer({
  items: seeds = [],
  encoded = false,
  onUnknown = () => {},
  now = Date.now,
} = {}) {
  const items = new Map();
  const tasks = new Map();
  const helpers = new Map();
  const unknownKinds = new Map();
  const calls = createCallQueue(seeds);
  let out = [];
  let lastStep = 0;

  const atOf = (line) => {
    const parsed = Date.parse(line.created_at);
    return Number.isNaN(parsed) ? now() : parsed;
  };

  function track(item) {
    const task = item.running === true && item.type === "tool" ? taskOf(item.output) : null;
    if (task) tasks.set(task, item.id);
    if (item.helper) helpers.set(item.helper, item.id);
  }

  function add(item) {
    if (items.has(item.id)) return;
    items.set(item.id, item);
    out.push({ ev: "item", item: { ...item } });
    if (items.size > MAX_ITEMS) items.delete(items.keys().next().value);
  }

  function patch(id, fields) {
    const item = items.get(id);
    if (!item) return;
    const changed = Object.fromEntries(
      Object.entries(fields).filter(([key, value]) => item[key] !== value)
    );
    if (Object.keys(changed).length === 0) return;
    Object.assign(item, changed);
    track(item);
    out.push({ ev: "patch", id, fields: changed });
  }

  function upsert(item, field) {
    if (!items.has(item.id)) return add(item);
    return patch(item.id, { [field]: item[field] });
  }

  function noteUnknown(key, count = 1) {
    const kind = unknownKinds.has(key) || unknownKinds.size < MAX_UNKNOWN ? key : OTHER_KIND;
    if (!unknownKinds.has(kind)) onUnknown(kind);
    unknownKinds.set(kind, (unknownKinds.get(kind) ?? 0) + count);
  }

  function closeTools() {
    const background = new Set(tasks.values());
    for (const item of items.values()) {
      if (item.type === "tool" && item.running && !background.has(item.id))
        patch(item.id, { running: false });
    }
  }

  function onPrompt(line) {
    closeTools();
    const text = userText(line.content);
    if (text !== "") add(userItem(idOf(line.step_index), { text, images: [] }, atOf(line)));
  }

  function onReply(line) {
    const id = idOf(line.step_index);
    const at = atOf(line);
    if (textOf(line.thinking) !== "")
      add({ id: `${id}:thinking`, type: "thinking", ms: null, tokens: null, live: false });
    const md = textOf(line.content);
    if (md.trim() !== "") upsert({ id: `${id}:text`, type: "text", md, at, open: false }, "md");
    addCalls(line, at);
  }

  function addUnread({ oversize }) {
    let n = 0;
    while (items.has(`step:${lastStep}:unread:${n}`)) n += 1;
    add(unreadItem(`step:${lastStep}:unread:${n}`, oversize));
  }

  function noteMisshapen(kind) {
    noteUnknown(kind);
    addUnread({ oversize: false });
  }

  function onUnknownType({ type, tool_calls: given }) {
    const note = Array.isArray(given) && given.length > 0 ? noteMisshapen : noteUnknown;
    note(type.slice(0, 80));
  }

  function addCall(item, dropped) {
    const known = items.get(item.id);
    if (!known) return add(dropped ? { ...item, cut: true } : item);
    if (dropped || !sameCall(known, item)) patch(item.id, { cut: true });
  }

  function addCalls(line, at) {
    const given = Array.isArray(line.tool_calls) ? line.tool_calls : [];
    const real = given.filter(isObject);
    if (real.length < given.length) noteUnknown("malformed-call", given.length - real.length);
    if (real.length > MAX_CALLS) noteUnknown("calls-left-out", real.length - MAX_CALLS);
    const added = real
      .slice(0, MAX_CALLS)
      .map((call, index) => callItem(callId(line.step_index, index), call, { at, encoded }));
    added.forEach((item) => addCall(item, real.length < given.length));
    calls.open(added.map((item) => item.id));
  }

  function onHelperStarted(item, result) {
    if (result.failed) {
      patch(item.id, { running: false, last: firstLine(result.body) || null });
      return;
    }
    const helper = helperOf(result.body);
    if (helper) patch(item.id, { helper });
  }

  function onResult(line) {
    const item = items.get(calls.answerFor(line.step_index));
    if (item?.type === "agent") {
      onHelperStarted(item, resultOf(line, item.type));
      return;
    }
    if (item?.type !== "tool") {
      noteUnknown("result-without-call");
      return;
    }
    patch(item.id, toolFields(item, resultOf(line, item.name)));
  }

  function onTaskDone(id, text, endedAt) {
    const item = items.get(id);
    if (!item) return;
    const output = cutText(text, LIMITS.TOOL_OUTPUT_BYTES);
    patch(id, {
      output: output.text,
      cut: item.cut || output.cut,
      error: failedExit(exitCodeOf(text)),
      running: false,
      ms: elapsed(item, endedAt),
    });
  }

  function onReport(id, text) {
    patch(id, { last: firstLine(text) || null });
  }

  const openHelpers = () =>
    [...items.values()]
      .filter((item) => item.type === "agent" && item.running === true && item.helper)
      .map(({ id, helper, last }) => ({ id, helper, reported: last !== null }));

  function amend(id, fields) {
    out = [];
    patch(id, fields);
    return out;
  }

  function endHelper(id, final = "") {
    out = [];
    const item = items.get(id);
    if (item) patch(id, { running: false, last: item.last ?? (firstLine(final) || null) });
    return out;
  }

  function onSystem(line) {
    const message = systemMessage(line.content);
    if (!message) return;
    const { sender, text } = message;
    if (tasks.has(sender)) {
      onTaskDone(tasks.get(sender), text, atOf(line));
      return;
    }
    if (helpers.has(sender)) {
      onReport(helpers.get(sender), text);
      return;
    }
    if (line.step_index === 0) add(userItem(idOf(0), { text, images: [] }, atOf(line)));
  }

  const LINES = {
    USER_INPUT: onPrompt,
    PLANNER_RESPONSE: onReply,
    GENERIC: onResult,
    SYSTEM_MESSAGE: onSystem,
    ERROR_MESSAGE: (line) =>
      add({
        id: idOf(line.step_index),
        type: "error",
        kind: "error",
        text: textOf(line.content) || textOf(line.error),
      }),
    CHECKPOINT: (line) => add({ id: idOf(line.step_index), type: "compact", pre: 0, post: 0 }),
  };

  for (const seed of seeds) {
    items.set(seed.id, { ...seed });
    track(seed);
    lastStep = Math.max(lastStep, Number(ITEM_STEP.exec(seed.id)?.[1] ?? 0));
  }

  function dispatch(line) {
    if (line?.type === UNREAD_LINE) return addUnread(line);
    if (!isLine(line)) return noteMisshapen("malformed");
    lastStep = line.step_index;
    const handle = Object.hasOwn(LINES, line.type) ? LINES[line.type] : onUnknownType;
    handle(line);
    if (!Array.isArray(line.tool_calls ?? [])) noteMisshapen("malformed-calls");
  }

  function push(line) {
    out = [];
    dispatch(line);
    return out;
  }

  function close() {
    out = [];
    for (const item of items.values()) {
      if (item.running === true) patch(item.id, { running: false });
    }
    return out;
  }

  return {
    push,
    close,
    openHelpers,
    endHelper,
    amend,
    items: () => [...items.values()],
    unknown: () => Object.fromEntries(unknownKinds),
  };
}
