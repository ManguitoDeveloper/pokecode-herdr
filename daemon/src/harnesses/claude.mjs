import { dirname, join } from "node:path";
import { stopState } from "../activity.mjs";
import { readClaudePrompts } from "../claudehistory.mjs";
import { listSessions, loadHistory, projectsRoot } from "../history.mjs";
import { createNormalizer } from "../normalize.mjs";
import { createUsageSource } from "../usagesource.mjs";

/** @import { TranscriptReader } from "./index.mjs" */

const SEEDS = {
  tool: (item) => ({ name: item.name, input: item.input }),
  agent: (item) => ({
    name: "Task",
    input: { description: item.description, subagent_type: item.kind },
  }),
};

function seedLine(item) {
  const seed = SEEDS[item.type];
  if (!seed || item.running !== true) return null;
  return {
    type: "assistant",
    uuid: `seed:${item.id}`,
    message: { content: [{ type: "tool_use", id: item.id, ...seed(item) }] },
  };
}

function primedNormalizer({ items = [], onUnknown }) {
  const normalizer = createNormalizer({ onUnknown });
  for (const item of items) {
    const line = seedLine(item);
    if (line) normalizer.push(line);
  }
  return { push: (line) => normalizer.push(line) };
}

/**
 * @param {{ projects?: string, claudeHistory?: string }} [options]
 * @returns {TranscriptReader}
 */
export function createClaudeReader({
  projects = projectsRoot(),
  claudeHistory = join(dirname(projects), "history.jsonl"),
} = {}) {
  return {
    id: "claude",
    roots: () => [projects],
    accepts: (real) => real.endsWith(".jsonl"),
    rejections: {
      outside: "path is outside the Claude projects folder",
      name: "path is not a .jsonl transcript",
    },
    loadHistory,
    createNormalizer: primedNormalizer,
    stopState,
    listSessions: ({ cwd, project }) => listSessions({ cwd, project, root: projects }),
    readPrompts: (cwd) => readClaudePrompts(claudeHistory, cwd),
    createQuotaSource: createUsageSource,
  };
}
