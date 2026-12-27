import { short } from "../../core/text.mjs";
import { capped, cappedText } from "./caps.mjs";

const TYPE_MAX_CHARS = 80;
const PLAIN_ID = /"conversationId":\s*"([A-Za-z0-9_-]+)"/;
const EXIT_CODE = /^Command exited with code (\d+)/m;

const TOOL_KINDS = Object.freeze({
  read_file: "read",
  view_file: "read",
  write_file: "write",
  write_to_file: "write",
  edit_file: "edit",
  replace_file_content: "edit",
  multi_replace_file_content: "edit",
  run_command: "shell",
  grep_search: "search",
  find_by_name: "search",
  list_dir: "search",
  search_web: "web",
  read_url_content: "web",
  invoke_subagent: "agents",
  ask_question: "ask",
  send_message: "message",
});

export const kindOf = (name) => (Object.hasOwn(TOOL_KINDS, name) ? TOOL_KINDS[name] : name);

const argsOf = (payload) => payload.toolCall?.args ?? {};

const typeOf = (payload) => short(capped(argsOf(payload).TypeName), TYPE_MAX_CHARS);

export const inputOf = (payload) => {
  const args = argsOf(payload);
  return {
    path: cappedText(args.Path ?? args.TargetFile ?? args.AbsolutePath),
    command: cappedText(args.CommandLine),
    description: cappedText(args.Role ?? args.toolSummary),
    pattern: cappedText(args.Query ?? args.Pattern),
    agentType: typeOf(payload) || undefined,
    background: false,
  };
};

export const launchedOf = (payload) => {
  if (kindOf(payload.toolCall?.name) !== "agents") return null;
  const found = PLAIN_ID.exec(String(payload.result ?? ""))?.[1];
  if (!found) return null;
  return { id: found, type: typeOf(payload), description: capped(argsOf(payload).Role) };
};

export const failed = (payload) => {
  if (payload.error) return true;
  if (kindOf(payload.toolCall?.name) !== "shell") return false;
  const code = EXIT_CODE.exec(String(payload.result ?? ""))?.[1];
  return code !== undefined && code !== "0";
};
