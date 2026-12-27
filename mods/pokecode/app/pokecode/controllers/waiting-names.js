/** @import { PokeCode } from "../pokecode.js" */
import { sessionOfTab } from "../../../features/terminal/utils/chat.js";
import { withName } from "../../../shared/lib/sessions/chat-names.js";
import { save } from "./frame.js";

/**
 * @param {PokeCode} shell
 * @param {string} tab
 */
export function holdName(shell, tab, parsed) {
  if (parsed.kind === "set") shell.waitingNames.set(tab, parsed);
  if (parsed.kind !== "set") shell.waitingNames.delete(tab);
}

/**
 * @param {PokeCode} shell
 * @param {Array<{ id: string }>} tabs
 */
export function adoptWaitingNames(shell, tabs, allPanes, files) {
  if (shell.waitingNames.size === 0) return;
  const open = new Set(tabs.map((tab) => tab.id));
  let names = shell.ui.names;
  for (const [tab, parsed] of shell.waitingNames) {
    if (!open.has(tab)) {
      shell.waitingNames.delete(tab);
      continue;
    }
    const session = sessionOfTab(tab, allPanes, files);
    if (session === null) continue;
    names = withName(names, session, parsed);
    shell.waitingNames.delete(tab);
  }
  if (names === shell.ui.names) return;
  shell.ui = { ...shell.ui, names };
  save(shell);
}
