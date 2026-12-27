/** @import { PokeCode } from "../pokecode.js" */
import { run, spaces, terminals } from "herdr";
import {
  actionSteps,
  buildAgentsModel,
  rowActions,
  tabIndex,
} from "../../../features/sidebar/components/agents/agents.model.js";
import { runStep } from "../../../features/sidebar/utils/agent-steps.js";
import { transcriptRecord } from "../pokecode.model.js";
import { terminalNames } from "./active.js";
import { agentActionProps } from "./props.js";

/** @param {PokeCode} shell */
function rowOf(shell, key) {
  const { rows } = buildAgentsModel({
    agents: shell.game.listed(),
    chats: shell.link.summaries(),
    terminals: terminals(),
    helpers: shell.game.helpers(),
    kinds: shell.game.kinds(),
    tabs: tabIndex(spaces()),
    transcripts: transcriptRecord(shell.game.files()),
    harnesses: shell.game.harnesses?.(),
    names: terminalNames(shell),
    activeChat: shell.active().chat,
  });
  return rows.find((row) => row.key === key) ?? null;
}

/** @param {PokeCode} shell */
function runAction(shell, action, row) {
  const context = {
    transcripts: transcriptRecord(shell.game.files()),
    activeSpace: spaces().find((space) => space.active)?.id,
  };
  const env = { run, props: agentActionProps(shell) };
  for (const step of actionSteps(action, row, context)) runStep(step, env);
}

/** @param {PokeCode} shell */
export function agentMenu(shell, key) {
  if (!shell.ready) return [];
  const row = rowOf(shell, key);
  if (row === null) return [];
  return rowActions(row).map((item) => ({ ...item, run: () => runAction(shell, item.id, row) }));
}
