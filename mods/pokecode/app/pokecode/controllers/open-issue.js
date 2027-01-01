/** @import { PokeCode } from "../pokecode.js" */
import { touch } from "./frame.js";

/** @param {PokeCode} shell */
export function raiseIssue(shell, issue) {
  const raised = { tab: shell.active().tab, ...issue };
  shell.openIssue = raised;
  touch(shell);
  return raised;
}

/** @param {PokeCode} shell */
export function dropIssue(shell, raised) {
  if (shell.openIssue !== raised) return;
  shell.openIssue = null;
  touch(shell);
}

const PASSED_BY_SENDING = new Set(["screen", "background"]);

/** @param {PokeCode} shell */
export function clearPassed(shell, chat) {
  const issue = shell.openIssue;
  if (issue?.chat === chat && PASSED_BY_SENDING.has(issue.reason)) dropIssue(shell, issue);
}

/** @param {PokeCode} shell */
export function issueOf(shell, active) {
  if (shell.openIssue?.reason === "outage" && shell.link.status() === "up") shell.openIssue = null;
  const issue = shell.openIssue;
  return issue && issue.tab === active.tab ? issue : null;
}
