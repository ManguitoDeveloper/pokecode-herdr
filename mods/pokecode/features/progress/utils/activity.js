import { SOURCES } from "../../../shared/lib/sessions/claude-tabs.js";

const RESTING = new Set(["idle", "done"]);
const UNNAMED = "New chat";
const UNKNOWN = Object.freeze({
  cwd: null,
  resting: false,
  worked: false,
  at: null,
  past: false,
  idle: false,
  unsent: false,
});

const unused = (identity) => identity?.source === SOURCES.intent && !identity.used;

export function chatActivity(view, summary, unidentified = false) {
  const { terminal } = view;
  const harness = view.chip?.harness ?? null;
  if (terminal)
    return {
      harness,
      past: !(terminal.start === "fresh" && unused(terminal.identity)),
      idle: false,
      unsent: false,
      cwd: terminal.cwd ?? null,
      resting: RESTING.has(terminal.status),
      worked: Boolean(terminal.ref),
      at: null,
    };
  if (!summary) return { ...UNKNOWN, harness, ...(unidentified && { unknown: true }) };
  const worked = summary.tokens?.total > 0;
  return {
    harness,
    past: worked,
    idle: summary.state === "idle",
    cwd: summary.cwd ?? null,
    resting: RESTING.has(summary.state),
    worked,
    at: summary.updated ?? null,
    unsent: summary.state === "idle" && !worked && summary.title === UNNAMED,
  };
}
