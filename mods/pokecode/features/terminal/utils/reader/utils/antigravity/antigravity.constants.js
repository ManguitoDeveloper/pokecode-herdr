import { ANTIGRAVITY } from "../../../../../../shared/lib/harness/antigravity.constants.js";

const { name } = ANTIGRAVITY;

export const ANTIGRAVITY_COPY = Object.freeze({
  starting: `${name} is still starting. Try again in a moment`,
  asking: `${name} is asking something in the terminal. Answer it first`,
  noInputBox: `${name}'s screen changed, so PokeCode will not type here. Use the terminal.`,
  shellMode: `${name}'s shell mode is on. Leave it in the terminal first`,
  held: `Your answer waited and may have gone to a different prompt. Check what ${name} ran.`,
});

export const ANTIGRAVITY_HINT = "? for shortcuts";
export const ANTIGRAVITY_CANCEL = "esc to cancel";
export const ANTIGRAVITY_QUEUED = "  Press up to edit queued messages";

export const ANTIGRAVITY_PLACEHOLDERS = Object.freeze([
  "Accept-edits mode: file edits auto-approved (shift+tab to cycle)",
  "Auto mode: edits & safe commands auto-approved (shift+tab to cycle)",
  "Plan mode: research & plan only (shift+tab to cycle)",
]);

export const ANTIGRAVITY_MODE_BY_LABEL = Object.freeze({
  "accept-edits": "acceptEdits",
  auto: "auto",
  plan: "plan",
});
