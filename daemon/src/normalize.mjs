import { blockKey, decisionOf, lineKey, userBlockKey } from "./itemkinds.mjs";
import { LIMITS, toolSummary } from "./protocol.mjs";
import { parseUserText } from "./userwrap.mjs";

const AGENT_TOOLS = new Set(["Task", "Agent"]);
const SYNTHETIC_MODEL = "<synthetic>";
const ABORTED = "aborted_streaming";
const MAX_ITEMS = 5000;
const MAX_SEEN = 20000;
const MAX_UNKNOWN = 100;
const OTHER_KIND = "other";
const LAST_CHARS = 200;
const MAX_DEPTH = 100;
const TOO_DEEP = "[too deep]";
const INJECTED = /<(system-reminder|ide_[a-z_]+)>[\s\S]*?<\/\1>/g;
const SLASH = /^\/([A-Za-z][\w:.-]*)(?:\s+([\s\S]*))?$/;

const TEXT_KINDS = [
  ["empty", (text) => text === ""],
  [
    "summary",
    (text) => text.startsWith("This session is being continued from a previous conversation"),
  ],
  ["interrupt", (text) => text.startsWith("[Request interrupted by user")],
  ["caveat", (text) => text.startsWith("<local-command-caveat>")],
  ["notification", (text) => text.startsWith("<task-notification>")],
  ["output", (text) => /^<local-command-std(?:out|err)>/.test(text)],
  ["bash-output", (text) => /^<bash-std(?:out|err)>/.test(text)],
  ["bash-input", (text) => text.startsWith("<bash-input>")],
  ["command", (text) => text.startsWith("<command-name>") || text.startsWith("<command-message>")],
  ["slash", (text) => SLASH.test(text)],
];

const TURN_KINDS = new Set(["bash-input", "command", "slash", "prompt"]);

function tagText(text, name) {
  return new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text)?.[1] ?? null;
}

function localOutput(text) {
  return tagText(text, "local-command-stdout") ?? tagText(text, "local-command-stderr") ?? "";
}

function systemOutput(content) {
  return (
    tagText(content, "local-command-stdout") ?? tagText(content, "local-command-stderr") ?? content
  );
}

function userKind(text) {
  const trimmed = text.trim();
  const found = TEXT_KINDS.find(([, matches]) => matches(trimmed));
  if (found) return found[0];
  return "prompt";
}

function joinText(blocks) {
  return blocks
    .filter((block) => block?.type === "text" && typeof block.text === "string")
    .map((block) => block.text)
    .join("\n");
}

function blocksOf(content) {
  if (typeof content === "string") return [{ type: "text", text: content }];
  if (Array.isArray(content)) return content;
  return [];
}

function imageBytes(source) {
  if (source?.type !== "base64" || typeof source.data !== "string") return 0;
  const padding = source.data.length - source.data.replace(/=+$/, "").length;
  return Math.floor((source.data.length * 3) / 4) - padding;
}

function userContent(line) {
  const blocks = blocksOf(line.message?.content);
  return {
    results: blocks.filter((block) => block?.type === "tool_result"),
    text: joinText(blocks).replace(INJECTED, "").trim(),
    images: blocks
      .filter((block) => block?.type === "image")
      .map((block, index) => ({ name: `image-${index + 1}`, bytes: imageBytes(block.source) })),
  };
}

function kindOf(content) {
  const kind = userKind(content.text);
  if (kind === "empty" && content.images.length > 0) return "prompt";
  return kind;
}

function queuedPrompt(line) {
  const queued = line.attachment;
  if (queued?.type !== "queued_command" || queued.commandMode !== "prompt") return null;
  if (queued.origin?.kind !== undefined && queued.origin.kind !== "human") return null;
  if (line.isMeta === true || queued.isMeta === true) return null;
  return queued;
}

function skipsUser(line) {
  return (
    line.isReplay === true ||
    line.isMeta === true ||
    line.isCompactSummary === true ||
    Boolean(line.parent_tool_use_id)
  );
}

function parseCommand(text, kind) {
  if (kind === "slash") {
    const match = SLASH.exec(text.trim());
    return { name: match[1], args: (match[2] ?? "").trim() };
  }
  const name = tagText(text, "command-name") ?? tagText(text, "command-message") ?? "";
  return {
    name: name.trim().replace(/^\//, ""),
    args: (tagText(text, "command-args") ?? "").trim(),
  };
}

function resultText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return joinText(content);
}

export function cutText(text, limit) {
  if (text.length <= limit) return { text, cut: false };
  return { text: text.slice(0, limit), cut: true };
}

export function capValue(value, flags, depth = 0) {
  if (typeof value === "string") {
    const capped = cutText(value, LIMITS.TOOL_OUTPUT_BYTES);
    if (capped.cut) flags.cut = true;
    return capped.text;
  }
  if (value === null || typeof value !== "object") return value;
  if (depth >= MAX_DEPTH) {
    flags.cut = true;
    return TOO_DEEP;
  }
  if (Array.isArray(value)) return value.map((entry) => capValue(entry, flags, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, capValue(entry, flags, depth + 1)])
  );
}

export function firstLine(text) {
  return text.trim().split("\n")[0].slice(0, LAST_CHARS);
}

function count(value) {
  if (typeof value === "number") return value;
  return 0;
}

export function isTurnStart(line) {
  if (line?.type !== "user" || skipsUser(line)) return false;
  return TURN_KINDS.has(kindOf(userContent(line)));
}

export function promptLabel(line) {
  const content = userContent(line);
  const kind = kindOf(content);
  if (kind === "slash" || kind === "command") {
    const { name, args } = parseCommand(content.text, kind);
    return `/${name} ${args}`.trim();
  }
  if (kind === "bash-input") return `!${tagText(content.text, "bash-input") ?? ""}`;
  return parseUserText(content.text).text;
}

export function userItem(id, content, at, extra = {}) {
  const parsed = parseUserText(content.text);
  const item = {
    id,
    type: "user",
    text: parsed.text,
    images: content.images,
    files: [],
    at,
    ...extra,
  };
  if (parsed.via !== null) item.via = parsed.via;
  if (parsed.blocks.length > 0) item.blocks = parsed.blocks;
  return item;
}

/** @param {{ now?: () => number, onUnknown?: (...args: any[]) => any }} [options] */
export function createNormalizer({ now = Date.now, onUnknown = () => {} } = {}) {
  const items = new Map();
  const live = new Set();
  const started = new Map();
  const counters = new Map();
  const seen = new Set();
  const unknownKinds = new Map();
  let out = [];
  let pending = null;
  let pendingShell = null;
  let messageId = null;
  let thinkingId = null;
  let sequence = 0;

  const at = (line) => {
    const parsed = Date.parse(line.timestamp);
    if (Number.isNaN(parsed)) return now();
    return parsed;
  };

  const isLive = (item) => item.running === true || item.open === true || item.live === true;

  function add(item) {
    if (items.has(item.id)) return false;
    items.set(item.id, item);
    if (isLive(item)) live.add(item.id);
    out.push({ ev: "item", item: { ...item } });
    if (items.size > MAX_ITEMS) {
      const oldest = items.keys().next().value;
      items.delete(oldest);
      live.delete(oldest);
      started.delete(oldest);
    }
    return true;
  }

  function patch(id, fields) {
    const item = items.get(id);
    if (!item) return;
    const changed = Object.fromEntries(
      Object.entries(fields).filter(([key, value]) => item[key] !== value)
    );
    if (Object.keys(changed).length === 0) return;
    Object.assign(item, changed);
    if (!isLive(item)) live.delete(id);
    out.push({ ev: "patch", id, fields: changed });
  }

  function noteUnknown(key) {
    const kind = unknownKinds.has(key) || unknownKinds.size < MAX_UNKNOWN ? key : OTHER_KIND;
    const first = !unknownKinds.has(kind);
    unknownKinds.set(kind, (unknownKinds.get(kind) ?? 0) + 1);
    if (first) onUnknown(kind);
  }

  function fresh(line) {
    if (typeof line.uuid !== "string") return true;
    if (seen.has(line.uuid)) return false;
    seen.add(line.uuid);
    if (seen.size > MAX_SEEN) seen.delete(seen.values().next().value);
    return true;
  }

  function lineId(line) {
    if (typeof line.uuid === "string") return line.uuid;
    sequence += 1;
    return `line:${sequence}`;
  }

  const CLOSED_FIELDS = {
    tool: { running: false },
    agent: { running: false },
    shell: { running: false },
    text: { open: false },
    thinking: { live: false },
  };

  function closeLive() {
    for (const id of [...live]) patch(id, CLOSED_FIELDS[items.get(id)?.type] ?? {});
    started.clear();
  }

  function completeCommand(output) {
    if (!pending) return;
    const { id, name, args } = pending;
    pending = null;
    add({
      id,
      type: "command",
      name,
      args,
      output: cutText(output, LIMITS.TOOL_OUTPUT_BYTES).text,
    });
  }

  function flushPending() {
    completeCommand("");
  }

  function applyToolResult(result, when) {
    const item = items.get(result.tool_use_id);
    if (!item) return;
    const text = resultText(result.content);
    if (item.type === "agent") {
      patch(item.id, { running: false, last: item.last ?? (firstLine(text) || null) });
      return;
    }
    if (item.type !== "tool") return;
    const output = cutText(text, LIMITS.TOOL_OUTPUT_BYTES);
    const since = started.get(item.id);
    started.delete(item.id);
    patch(item.id, {
      output: output.text,
      cut: item.cut || output.cut,
      error: result.is_error === true,
      running: false,
      ms: since === undefined ? item.ms : Math.max(0, when - since),
    });
  }

  function startCommand(line, content, kind) {
    flushPending();
    closeLive();
    pending = { id: lineId(line), ...parseCommand(content.text, kind) };
  }

  const USER_HANDLERS = {
    empty: () => {},
    summary: () => {},
    caveat: () => {},
    notification: () => {},
    interrupt: () => closeLive(),
    output: (line, content) => completeCommand(localOutput(content.text)),
    "bash-input": (line, content) => {
      flushPending();
      closeLive();
      const command = tagText(content.text, "bash-input") ?? "";
      const id = lineId(line);
      add({
        id,
        type: "shell",
        command,
        stdout: "",
        stderr: "",
        code: null,
        running: true,
        cut: false,
      });
      pendingShell = id;
    },
    "bash-output": (line, content) => {
      if (!pendingShell) return;
      const stdout = cutText(tagText(content.text, "bash-stdout") ?? "", LIMITS.SHELL_OUTPUT_BYTES);
      const stderr = cutText(tagText(content.text, "bash-stderr") ?? "", LIMITS.SHELL_OUTPUT_BYTES);
      patch(pendingShell, {
        stdout: stdout.text,
        stderr: stderr.text,
        cut: stdout.cut || stderr.cut,
        running: false,
      });
      pendingShell = null;
    },
    command: startCommand,
    slash: startCommand,
    prompt: (line, content) => {
      flushPending();
      closeLive();
      add(userItem(lineId(line), content, at(line)));
    },
  };
  function handleUser(line) {
    if (skipsUser(line) || !fresh(line)) return;
    for (const block of blocksOf(line.message?.content)) {
      if (decisionOf(userBlockKey(block)) === null) noteUnknown(userBlockKey(block));
    }
    const content = userContent(line);
    const when = at(line);
    for (const result of content.results) applyToolResult(result, when);
    const kind = kindOf(content);
    USER_HANDLERS[kind](line, content, kind);
  }

  function handleAttachment(line) {
    const queued = queuedPrompt(line);
    if (queued === null || !fresh(line)) return;
    const content = userContent({ message: { content: queued.prompt } });
    if (content.text === "" && content.images.length === 0) return;
    add(userItem(lineId(line), content, at(line), { midTurn: true }));
  }

  function childActivity(parent, message) {
    const agent = items.get(parent);
    if (agent?.type !== "agent") return;
    const blocks = blocksOf(message.content);
    const lastText = blocks.filter((block) => block?.type === "text" && block.text?.trim()).at(-1);
    if (lastText) {
      patch(parent, { last: firstLine(lastText.text) });
      return;
    }
    const lastTool = blocks.filter((block) => block?.type === "tool_use").at(-1);
    if (lastTool)
      patch(parent, {
        last: `${lastTool.name} ${toolSummary(lastTool.name, lastTool.input)}`.trim(),
      });
  }

  function handleSynthetic(line, message) {
    if (line.isApiErrorMessage === true) {
      add({
        id: lineId(line),
        type: "error",
        kind: "api_error",
        text: joinText(blocksOf(message.content)),
      });
      return;
    }
    completeCommand(joinText(blocksOf(message.content)));
  }

  function textBlock(block, ctx) {
    const text = typeof block.text === "string" ? block.text : "";
    if (items.has(ctx.id)) {
      patch(ctx.id, { md: text, at: ctx.at, open: false });
      return;
    }
    if (text.trim() === "") return;
    add({ id: ctx.id, type: "text", md: text, at: ctx.at, open: false });
  }

  function thinkingBlock(block, ctx) {
    const existing = items.get(ctx.id);
    const duration = ctx.line.thinkingDurationMs;
    const tokens = ctx.message.usage?.output_tokens_details?.thinking_tokens;
    const fields = {
      ms: (typeof duration === "number" ? duration : existing?.ms) ?? null,
      tokens: (typeof tokens === "number" ? tokens : existing?.tokens) ?? null,
      live: false,
    };
    if (existing) {
      patch(ctx.id, fields);
      return;
    }
    add({ id: ctx.id, type: "thinking", ...fields });
  }

  function toolBlock(block, ctx) {
    const id = block.id ?? ctx.id;
    const input = block.input !== null && typeof block.input === "object" ? block.input : {};
    started.set(id, ctx.at);
    if (AGENT_TOOLS.has(block.name)) {
      const kind = typeof input.subagent_type === "string" ? input.subagent_type : null;
      add({
        id,
        type: "agent",
        kind,
        description: String(input.description ?? firstLine(String(input.prompt ?? ""))),
        running: true,
        last: null,
      });
      return;
    }
    const flags = { cut: false };
    const capped = capValue(input, flags);
    add({
      id,
      type: "tool",
      name: String(block.name),
      summary: toolSummary(block.name, input),
      input: capped,
      output: null,
      error: false,
      running: true,
      ms: null,
      cut: flags.cut,
      at: ctx.at,
    });
  }

  function namedToolBlock(block, ctx) {
    if (typeof block.name !== "string" || block.name === "") return;
    if (block.input === null || typeof block.input !== "object") return;
    toolBlock(block, ctx);
  }

  function resultBlock(block, ctx) {
    const failed = block.is_error === true || String(block.content?.type ?? "").endsWith("_error");
    applyToolResult(
      { tool_use_id: block.tool_use_id, content: block.content, is_error: failed },
      ctx.at
    );
  }

  const BLOCKS = {
    "block/text": textBlock,
    "block/thinking": thinkingBlock,
    "block/redacted_thinking": thinkingBlock,
    "block/tool_use": toolBlock,
    "block/server_tool_use": namedToolBlock,
    "block/mcp_tool_use": namedToolBlock,
    "block/mcp_tool_result": resultBlock,
    "block/web_search_tool_result": resultBlock,
    "block/web_fetch_tool_result": resultBlock,
    "block/code_execution_tool_result": resultBlock,
  };

  function handleBlock(block, ctx) {
    const key = blockKey(block);
    const decision = decisionOf(key);
    if (decision === null) {
      noteUnknown(key);
      return;
    }
    if (decision !== "hide") BLOCKS[key](block, ctx);
  }

  function handleAssistant(line) {
    const message = line.message;
    if (message === null || typeof message !== "object" || !fresh(line)) return;
    if (line.parent_tool_use_id) {
      childActivity(line.parent_tool_use_id, message);
      return;
    }
    if (message.model === SYNTHETIC_MODEL) {
      handleSynthetic(line, message);
      return;
    }
    flushPending();
    const base = message.id ?? lineId(line);
    for (const block of blocksOf(message.content)) {
      const n = counters.get(base) ?? 0;
      counters.set(base, n + 1);
      const ctx = { id: `${base}:${n}`, at: at(line), line, message };
      handleBlock(block ?? {}, ctx);
    }
  }

  function resultError(line) {
    const failed = line.is_error === true || String(line.subtype).startsWith("error");
    if (!failed || line.terminal_reason === ABORTED) return null;
    let kind = String(line.subtype);
    if (kind === "success") kind = "error";
    const errors = Array.isArray(line.errors) ? line.errors.join("\n") : "";
    const text = errors || (typeof line.result === "string" && line.result) || kind;
    return { id: lineId(line), type: "error", kind, text };
  }

  function handleResult(line) {
    flushPending();
    closeLive();
    counters.clear();
    messageId = null;
    const error = resultError(line);
    if (error) add(error);
  }

  function handleReset(line) {
    pending = null;
    closeLive();
    counters.clear();
    add({ id: lineId(line), type: "reset" });
  }

  function addError(line, kind, text) {
    if (!fresh(line)) return;
    add({ id: lineId(line), type: "error", kind, text });
  }

  const plain = (value) => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);

  function handleToolProgress(line) {
    const item = items.get(line.tool_use_id);
    if (
      item?.type !== "tool" ||
      item.running !== true ||
      typeof line.elapsed_time_seconds !== "number"
    )
      return;
    patch(item.id, { elapsedMs: Math.round(line.elapsed_time_seconds * 1000) });
  }

  function handleTaskProgress(line) {
    const summary = plain(line.summary);
    if (summary === null || items.get(line.tool_use_id)?.type !== "agent") return;
    patch(line.tool_use_id, { last: firstLine(summary) });
  }

  function handleAuthStatus(line) {
    const text = plain(line.error);
    if (text !== null) addError(line, "auth_status", text);
  }

  function handleApiRetry(line) {
    const reason = plain(line.error) ?? "error";
    const status = typeof line.error_status === "number" ? ` (${line.error_status})` : "";
    addError(
      line,
      "api_retry",
      `The request failed with ${reason}${status}. Retrying, attempt ${count(line.attempt)} of ${count(line.max_retries)}.`
    );
  }

  function handleRefusal(line) {
    addError(line, String(line.subtype), plain(line.content) ?? "The model refused this request.");
  }

  function handlePermissionDenied(line) {
    addError(
      line,
      "permission_denied",
      plain(line.message) ?? `${String(line.tool_name)} was not allowed.`
    );
  }

  function handleMirrorError(line) {
    addError(
      line,
      "mirror_error",
      `Could not mirror this session: ${plain(line.error) ?? "unknown error"}.`
    );
  }

  function handleWritesLost(line) {
    const lost = Array.isArray(line.lost)
      ? line.lost.join(" and ").replaceAll("_", " ")
      : "session data";
    addError(line, "session_writes_lost", `The disk is full: ${lost} could not be saved.`);
  }

  const SYSTEM = {
    compact_boundary: (line) => {
      const meta = line.compact_metadata ?? line.compactMetadata ?? {};
      pending = null;
      add({
        id: lineId(line),
        type: "compact",
        pre: count(meta.pre_tokens ?? meta.preTokens),
        post: count(meta.post_tokens ?? meta.postTokens),
      });
    },
    local_command: (line) => completeCommand(systemOutput(String(line.content ?? ""))),
    thinking_tokens: (line) => {
      if (live.has(thinkingId) && typeof line.estimated_tokens === "number")
        patch(thinkingId, { tokens: line.estimated_tokens });
    },
  };

  const STREAM_START = {
    text: (block, id, when) =>
      add({
        id,
        type: "text",
        md: typeof block.text === "string" ? block.text : "",
        at: when,
        open: true,
      }),
    thinking: (block, id, when) => {
      started.set(id, when);
      thinkingId = id;
      add({ id, type: "thinking", ms: null, tokens: null, live: true });
    },
  };

  const STREAM_DELTA = {
    text_delta: (event, id) => {
      const item = items.get(id);
      if (item?.type !== "text" || typeof event.delta.text !== "string") return;
      item.md += event.delta.text;
      out.push({ ev: "delta", id, text: event.delta.text });
    },
  };

  const STREAM_STOP = {
    text: (id) => patch(id, { open: false }),
    thinking: (id, when) => {
      const since = started.get(id);
      started.delete(id);
      patch(id, { ms: since === undefined ? null : Math.max(0, when - since), live: false });
    },
  };

  const STREAM = {
    message_start: (event) => {
      messageId = event.message?.id ?? null;
    },
    content_block_start: (event, when) => {
      if (messageId === null) return;
      STREAM_START[event.content_block?.type]?.(
        event.content_block,
        `${messageId}:${event.index}`,
        when
      );
    },
    content_block_delta: (event) => {
      if (messageId === null) return;
      STREAM_DELTA[event.delta?.type]?.(event, `${messageId}:${event.index}`);
    },
    content_block_stop: (event, when) => {
      if (messageId === null) return;
      const id = `${messageId}:${event.index}`;
      STREAM_STOP[items.get(id)?.type]?.(id, when);
    },
  };

  function handleStream(line) {
    if (line.parent_tool_use_id || line.event === null || typeof line.event !== "object") return;
    STREAM[line.event.type]?.(line.event, at(line));
  }

  const LINES = {
    user: handleUser,
    "attachment/queued_command": handleAttachment,
    assistant: handleAssistant,
    result: handleResult,
    conversation_reset: handleReset,
    stream_event: handleStream,
    tool_progress: handleToolProgress,
    auth_status: handleAuthStatus,
    "system/compact_boundary": SYSTEM.compact_boundary,
    "system/local_command": SYSTEM.local_command,
    "system/local_command_output": SYSTEM.local_command,
    "system/thinking_tokens": SYSTEM.thinking_tokens,
    "system/task_progress": handleTaskProgress,
    "system/api_retry": handleApiRetry,
    "system/model_refusal_fallback": handleRefusal,
    "system/model_refusal_no_fallback": handleRefusal,
    "system/permission_denied": handlePermissionDenied,
    "system/mirror_error": handleMirrorError,
    "system/session_writes_lost": handleWritesLost,
  };

  function push(line) {
    out = [];
    if (line === null || typeof line !== "object" || typeof line.type !== "string") return out;
    const key = lineKey(line);
    const decision = decisionOf(key);
    if (decision === null) noteUnknown(key);
    if (decision !== null && decision !== "hide") LINES[key](line);
    return out;
  }

  function close() {
    out = [];
    flushPending();
    closeLive();
    return out;
  }

  return {
    push,
    close,
    items: () => [...items.values()],
    unknown: () => Object.fromEntries(unknownKinds),
    handled: () => ({ lines: Object.keys(LINES), blocks: Object.keys(BLOCKS) }),
  };
}

export function normalizeLines(lines, { now = Date.now, close = false } = {}) {
  const normalizer = createNormalizer({ now });
  for (const line of lines) normalizer.push(line);
  if (close) normalizer.close();
  return normalizer.items();
}
