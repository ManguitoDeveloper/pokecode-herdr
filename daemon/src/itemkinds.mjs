export const DECISIONS = Object.freeze(["render", "fold", "hide"]);

const LINE_TYPES = {
  render: ["assistant", "user", "result", "stream_event", "conversation_reset", "auth_status"],
  fold: ["tool_progress"],
  hide: [
    "tool_use_summary",
    "prompt_suggestion",
    "rate_limit_event",
    "summary",
    "custom-title",
    "ai-title",
    "agent-name",
    "agent-setting",
    "last-prompt",
    "mode",
    "permission-mode",
    "atis-latch",
    "tools-used",
    "file-history-snapshot",
    "file-history-delta",
    "cost-state",
    "pr-link",
    "tag",
    "session-owner",
    "isolation-latch",
    "frame-link",
    "queue-operation",
    "progress",
    "api-request",
    "api-request-shape",
    "api-request-blob",
    "artifact-autoreact-ledger",
    "artifact-comment-monitor",
  ],
};

const SYSTEM_SUBTYPES = {
  render: [
    "compact_boundary",
    "local_command",
    "local_command_output",
    "thinking_tokens",
    "api_retry",
    "model_refusal_fallback",
    "model_refusal_no_fallback",
    "permission_denied",
    "mirror_error",
    "session_writes_lost",
  ],
  fold: ["task_progress"],
  hide: [
    "init",
    "status",
    "task_started",
    "task_updated",
    "task_notification",
    "background_tasks_changed",
    "hook_started",
    "hook_progress",
    "hook_response",
    "control_request_progress",
    "plugin_install",
    "session_state_changed",
    "worker_shutting_down",
    "commands_changed",
    "notification",
    "files_persisted",
    "memory_recall",
    "elicitation_complete",
    "informational",
    "api_error",
    "away_summary",
    "scheduled_task_fire",
    "model_consent_fallback",
    "stop_hook_summary",
    "turn_duration",
  ],
};

const ATTACHMENT_TYPES = {
  render: ["queued_command"],
  hide: [
    "agent_listing_delta",
    "auto_mode",
    "bash_output_audience_note",
    "batching_reminder_sent",
    "command_permissions",
    "compact_file_reference",
    "credential_org",
    "date",
    "deferred_tools_delta",
    "deferred_tools_record",
    "edited_text_file",
    "environment",
    "file",
    "hook_additional_context",
    "hook_success",
    "instructions",
    "mcp_instructions_delta",
    "model",
    "nested_memory",
    "prompt_snapshot",
    "read_truncation_notice",
    "remote_session_change",
    "session_context",
    "silent_turn_reminder",
    "skill_listing",
    "task_status",
    "thinking_drop",
    "total_tokens_reminder",
  ],
};

const ASSISTANT_BLOCKS = {
  render: ["text", "thinking", "redacted_thinking", "tool_use", "server_tool_use", "mcp_tool_use"],
  fold: [
    "mcp_tool_result",
    "web_search_tool_result",
    "web_fetch_tool_result",
    "code_execution_tool_result",
  ],
  hide: [],
};

const USER_BLOCKS = {
  render: ["text", "image"],
  fold: ["tool_result"],
  hide: ["document", "tool_addition", "tool_removal"],
};

function rows(prefix, groups) {
  return Object.entries(groups).flatMap(([decision, names]) =>
    names.map((name) => [`${prefix}${name}`, decision])
  );
}

export const KIND_TABLE = Object.freeze(
  Object.fromEntries([
    ...rows("", LINE_TYPES),
    ...rows("system/", SYSTEM_SUBTYPES),
    ...rows("attachment/", ATTACHMENT_TYPES),
    ...rows("block/", ASSISTANT_BLOCKS),
    ...rows("user-block/", USER_BLOCKS),
  ])
);

const SUBTYPE_OF = new Map([
  ["system", (line) => line.subtype],
  ["attachment", (line) => line.attachment?.type],
]);

export function lineKey(line) {
  const subtype = SUBTYPE_OF.get(line.type)?.(line);
  if (typeof subtype !== "string") return line.type;
  return `${line.type}/${subtype}`;
}

export function blockKey(block) {
  return `block/${block?.type}`;
}

export function userBlockKey(block) {
  return `user-block/${block?.type}`;
}

export function decisionOf(key) {
  if (!Object.hasOwn(KIND_TABLE, key)) return null;
  return KIND_TABLE[key];
}
