import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { markSeen } from "./alive.mjs";
import { markApproval } from "./approval.mjs";
import { onPlanMode, onRead, onWrote } from "./binding.mjs";
import { CUE_HANDLERS } from "./cues.mjs";
import {
  ADAPTERS,
  AGENTS,
  AGENT_MAX_AGE_MS,
  FILE_MODE,
  PENDING,
  PENDING_MAX_AGE_MS,
  TERMINALS,
} from "./config.mjs";
import { ensurePrivateDirs, olderThan, ownFiles, prune } from "./files.mjs";
import { isSessionId, leadId } from "./ids.mjs";
import { onTaskStop } from "./kill.mjs";
import { onLaunch, onLaunched } from "./launch.mjs";
import { onProgress } from "./progress.mjs";
import { completeDeferred, deferStop, dropDeferred, onSessionEnd, onTurnEnd } from "./session.mjs";
import { bindShell } from "./shell.mjs";
import { onStart } from "./start.mjs";
import { onStop } from "./stop.mjs";
import { onNext, onTaskCompleted, onTaskCreated, onTaskUpdate, onTodos } from "./tasks.mjs";
import { noteTerminal } from "./terminal.mjs";

const PRUNE_EVERY_MS = 60 * 1000;
const CWD_MAX_CHARS = 4096;
const PRUNE_STAMP = join(AGENTS, ".pruned");

const POST_TOOL_BY_KIND = {
  edit: onWrote,
  shell: bindShell,
  write: onWrote,
  "plan-exit": onPlanMode,
  tasks: onTaskUpdate,
  todos: onTodos,
};

const onPostTool = (event, adapter) => {
  if (Object.hasOwn(POST_TOOL_BY_KIND, event.tool)) POST_TOOL_BY_KIND[event.tool](event, adapter);
};

const PROGRESS_HANDLERS = {
  "pre-tool": onRead,
  "post-tool": onPostTool,
  "tool-failed": bindShell,
  prompt: markApproval,
  "task-created": onTaskCreated,
  "task-completed": onTaskCompleted,
  stop: onNext,
};

const onToolCall = (event, adapter) => {
  if (event.tool === "agents") return onLaunch(event);
  if (event.agentId) onProgress(event, adapter);
};

const onToolDone = (event, adapter) => {
  if (event.tool === "agents") return onLaunched(event, adapter);
  onTaskStop(event);
};

const onHelperStop = (event, adapter) => {
  onStop(event, adapter);
  completeDeferred(event);
};

const HANDLERS = {
  "pre-tool": onToolCall,
  "post-tool": onToolDone,
  "agent-start": onStart,
  "agent-stop": onHelperStop,
  stop: onTurnEnd,
  "stop-deferred": deferStop,
  "turn-start": dropDeferred,
  "session-end": onSessionEnd,
};

const handlerIn = (table, event) => (Object.hasOwn(table, event.event) ? table[event.event] : null);

const attempt = (action, event, adapter) => {
  if (!action) return true;
  try {
    action(event, adapter);
    return true;
  } catch {
    return false;
  }
};

const pruneDue = () => {
  if (olderThan(PRUNE_STAMP, PRUNE_EVERY_MS) === false) return false;
  writeFileSync(PRUNE_STAMP, String(Date.now()), { mode: FILE_MODE });
  return true;
};

const sweep = () => {
  if (!pruneDue()) return;
  prune(AGENTS, AGENT_MAX_AGE_MS);
  prune(PENDING, PENDING_MAX_AGE_MS);
  prune(TERMINALS, AGENT_MAX_AGE_MS);
  for (const name of ownFiles(ADAPTERS)) prune(join(ADAPTERS, name), AGENT_MAX_AGE_MS);
};

const record = (event, adapter) => {
  const handler = handlerIn(HANDLERS, event);
  const quiet = event.event === "pre-tool" && event.tool !== "agents";
  const ignored = event.event === "post-tool" && !["agent-stop", "agents"].includes(event.tool);
  if (!handler || ignored || (quiet && !event.agentId)) return;
  ensurePrivateDirs(AGENTS, PENDING);
  try {
    handler(event, adapter);
  } finally {
    if (!quiet) sweep();
  }
};

const folderOf = (cwd) => (typeof cwd === "string" && cwd.length <= CWD_MAX_CHARS ? cwd : null);

export const dispatch = (normalized, adapter) => {
  if (!isSessionId(normalized.sessionId)) return;
  const event = { ...normalized, cwd: folderOf(normalized.cwd), terminal: leadId() };
  attempt(markSeen, event, adapter);
  attempt(handlerIn(PROGRESS_HANDLERS, event), event, adapter);
  attempt(handlerIn(CUE_HANDLERS, event), event, adapter);
  attempt(record, event, adapter);
  attempt(noteTerminal, event, adapter);
};
