import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { isSessionId, safe } from "../core/ids.mjs";
import { roleConfig, roleFoldersAbove } from "../core/roles.mjs";
import { expandHome } from "../core/text.mjs";
import {
  actualModel,
  lastReply,
  narrationOf,
  readRecords,
  reportOf,
} from "./claude/transcript.mjs";

export { actualModel, lastReply, narrationOf, readRecords, reportOf };

export const id = "claude";

export const events = Object.freeze({
  PreToolUse: "pre-tool",
  PostToolUse: "post-tool",
  PostToolUseFailure: "tool-failed",
  SubagentStart: "agent-start",
  SubagentStop: "agent-stop",
  Stop: "stop",
  StopFailure: "stop-failed",
  SessionStart: "session-start",
  SessionEnd: "session-end",
  UserPromptSubmit: "prompt",
  TaskCreated: "task-created",
  TaskCompleted: "task-completed",
  PostCompact: "compact",
});

export const matchers = Object.freeze({
  PreToolUse: Object.freeze([
    "Read|Edit|Write|MultiEdit|NotebookEdit|Grep|Glob|Bash|WebFetch|WebSearch",
    "Agent|Task",
  ]),
  PostToolUse: Object.freeze([
    "TaskStop|Edit|Write|MultiEdit|ExitPlanMode|TaskUpdate|TodoWrite|Bash|Agent|Task",
  ]),
  PostToolUseFailure: Object.freeze(["Bash"]),
});

export const blocking = Object.freeze(["PreToolUse Agent|Task", "SessionEnd", "UserPromptSubmit"]);

export const waitBudgetMs = 2250;

const TOOL_KINDS = Object.freeze({
  Agent: "agents",
  Task: "agents",
  TaskStop: "agent-stop",
  TaskUpdate: "tasks",
  TodoWrite: "todos",
  ExitPlanMode: "plan-exit",
  SubagentHandback: "handback",
  Bash: "shell",
  Read: "read",
  Edit: "edit",
  MultiEdit: "edit",
  NotebookEdit: "edit",
  Write: "write",
  Grep: "search",
  Glob: "search",
  WebFetch: "web",
  WebSearch: "web",
});

const PLAIN_ID = /^[a-zA-Z0-9_-]+$/;

const kindOf = (name) => (Object.hasOwn(TOOL_KINDS, name) ? TOOL_KINDS[name] : name);

const TASK_IDS = {
  "agent-stop": (input, payload) => input.task_id ?? payload.tool_response?.task_id,
  tasks: (input) => input.taskId ?? input.task_id,
};

const toolInput = (payload, kind) => {
  const input = payload.tool_input ?? {};
  return {
    path: input.file_path ?? input.notebook_path,
    command: input.command,
    description: input.description,
    pattern: input.pattern,
    agentType: input.subagent_type,
    background: input.run_in_background === true,
    taskId: Object.hasOwn(TASK_IDS, kind) ? TASK_IDS[kind](input, payload) : undefined,
    status: input.status,
    subject: input.subject,
    todos: input.todos,
  };
};

const taskInput = (payload) => ({ taskId: payload.task_id, subject: payload.task_subject });

const INPUTS = {
  "task-created": taskInput,
  "task-completed": taskInput,
};

const launchedOf = (payload) => {
  const response = payload.tool_response;
  const found = response?.agentId ?? response?.agent_id;
  if (typeof found !== "string" || !PLAIN_ID.test(found)) return null;
  return {
    id: found,
    description: response.description || payload.tool_input?.description || "",
  };
};

export const normalize = (payload) => {
  const name = payload?.hook_event_name;
  if (!Object.hasOwn(events, name)) return null;
  const event = events[name];
  const kind = kindOf(payload.tool_name);
  return [
    {
      harness: id,
      event,
      harnessEvent: name,
      sessionId: payload.session_id,
      agentId: payload.agent_id ?? null,
      agentType: payload.agent_type ?? null,
      cwd: payload.cwd ?? null,
      transcriptPath: payload.transcript_path,
      agentTranscriptPath: payload.agent_transcript_path,
      tool: kind,
      toolName: payload.tool_name,
      callId: payload.tool_use_id,
      input: Object.hasOwn(INPUTS, event) ? INPUTS[event](payload) : toolInput(payload, kind),
      planPath: payload.tool_response?.filePath ?? payload.tool_input?.planFilePath,
      launched: kind === "agents" ? launchedOf(payload) : null,
      backgroundTasks: payload.background_tasks ?? [],
      interrupt: payload.is_interrupt === true,
      prompt: payload.prompt,
      lastMessage: payload.last_assistant_message,
      source: payload.source,
      reason: payload.reason,
    },
  ];
};

export const passOutput = (payload, { view }) => {
  if (payload?.hook_event_name !== "UserPromptSubmit" || !isSessionId(payload.session_id))
    return "";
  const state = view();
  if (state === null) return "";
  const additionalContext = `PokeCode Progress view: ${state}`;
  return `${JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext } })}\n`;
};

export const roleDirs = (cwd) => roleFoldersAbove(cwd, ".claude");

export const roleFile = (type) => `${type}.md`;

export { roleConfig };

export const planDir = () => join(homedir(), ".claude", "plans");

export const transcriptOf = (event) => {
  const own = event.agentTranscriptPath;
  if (typeof own === "string" && own) return expandHome(own);
  const lead = event.transcriptPath;
  if (typeof lead !== "string" || !lead || !event.agentId) return "";
  const path = expandHome(lead);
  return join(
    dirname(path),
    basename(path, ".jsonl"),
    "subagents",
    `agent-${safe(event.agentId)}.jsonl`
  );
};
