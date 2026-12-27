import { join } from "node:path";
import { roleConfig, roleFoldersAbove } from "../core/roles.mjs";
import { expandHome } from "../core/text.mjs";

export { normalize } from "./antigravity/events.mjs";
export {
  actualModel,
  lastReply,
  narrationOf,
  readRecords,
  reportOf,
} from "./antigravity/transcript.mjs";
export { roleConfig };

export const id = "antigravity";

export const stateful = true;

export const events = Object.freeze({
  SessionStart: "session-start",
  PreInvocation: "prompt",
  PreToolUse: "pre-tool",
  PostToolUse: "post-tool",
  Stop: "stop",
});

const PRE_TOOLS =
  "read_file|view_file|write_file|write_to_file|edit_file|replace_file_content|multi_replace_file_content|run_command|grep_search|find_by_name|list_dir|search_web|invoke_subagent";
const POST_TOOLS =
  "write_file|write_to_file|edit_file|replace_file_content|multi_replace_file_content|run_command|invoke_subagent";

export const matchers = Object.freeze({
  PreToolUse: Object.freeze([PRE_TOOLS]),
  PostToolUse: Object.freeze([POST_TOOLS]),
});

export const blocking = Object.freeze([
  "SessionStart",
  "PreInvocation",
  `PreToolUse ${PRE_TOOLS}`,
  `PostToolUse ${POST_TOOLS}`,
  "Stop",
]);

export const waitBudgetMs = 0;

export const passOutput = () => "{}\n";

export const roleDirs = (cwd) => roleFoldersAbove(cwd, ".agents");

export const roleFile = (type) => join(type, "agent.md");

export const planDir = () => "";

export const transcriptOf = (event) =>
  event.agentTranscriptPath ? expandHome(event.agentTranscriptPath) : "";
