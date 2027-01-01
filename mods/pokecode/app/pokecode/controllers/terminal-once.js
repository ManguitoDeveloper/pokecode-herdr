/** @import { PokeCode } from "../pokecode.js" */
import { spaces } from "herdr";

const OPEN_WAIT_MS = 10000;

const allTabs = () => spaces().flatMap((space) => space.tabs);

/** @param {PokeCode} shell */
export function expectTerminal(shell, name) {
  shell.terminalNext = {
    name,
    known: new Set(allTabs().map((tab) => tab.id)),
    until: Date.now() + OPEN_WAIT_MS,
  };
}

/** @param {PokeCode} shell */
export function showExpectedTerminal(shell) {
  const next = shell.terminalNext;
  if (next === null) return;
  if (Date.now() >= next.until) {
    shell.terminalNext = null;
    return;
  }
  const tab = allTabs().find((entry) => entry.name === next.name && !next.known.has(entry.id));
  if (tab === undefined) return;
  shell.terminalNext = null;
  shell.visit = { tab: tab.id, auto: false, arrived: false };
}
