import { modeLabel } from "../../composer/composer.model.js";
import { inputBox } from "../utils/screen-state.js";
import { refusalOf } from "../utils/setting.js";

export const MODE_CYCLE = Object.freeze(["default", "acceptEdits", "plan", "auto"]);
export const PRESS_CAP = MODE_CYCLE.length + 1;
export const SETTLE_TRIES = 8;
export const SETTLE_MS = 200;
export const HELD_MS = 1000;
const FOOTER_ROWS = 3;

export const MODE_REFUSALS = Object.freeze({
  badMode: "Claude Code's Shift+Tab cannot reach that mode",
  unreadable: "Could not read Claude's current mode from the terminal. Check the terminal",
  stuck: "Claude did not change its mode. Check the terminal",
  held: "The mode key had to wait and may still arrive. Look at the terminal and set the mode there.",
  astray: "A Shift+Tab may have reached a prompt or a running turn. Check the terminal.",
});

export const SWITCHING_NOTICE = "Switching mode in the terminal…";

const FOOTER_MODE =
  /^[⏵⏸]+\s+(manual mode|plan mode|accept edits|auto mode|bypass permissions|don't ask)\s+on(?:\s|$)/;

const MODE_OF_FOOTER = Object.freeze({
  "manual mode": "default",
  "accept edits": "acceptEdits",
  "plan mode": "plan",
  "auto mode": "auto",
  "bypass permissions": "bypassPermissions",
  "don't ask": "dontAsk",
});

const CAUTION_MODES = new Set(["bypassPermissions", "auto"]);

export const unavailableText = (mode) =>
  `${modeLabel(mode)} is not available in this Claude session`;

const stoppedText = (mode) => `Stopped at ${modeLabel(mode)}. Check the terminal.`;

export class SwitchStopped extends Error {
  constructor(message, observed) {
    super(message);
    this.observed = observed;
  }

  get warn() {
    return CAUTION_MODES.has(this.observed);
  }

  get notice() {
    return stoppedText(this.observed);
  }
}

export class UnreachableMode extends SwitchStopped {
  constructor(mode, observed = null) {
    super(unavailableText(mode), observed);
    this.mode = mode;
  }

  get notice() {
    if (this.warn) return stoppedText(this.observed);
    return this.message;
  }
}

export class HeldPress extends SwitchStopped {
  /** @param {string} observed @param {string} [message] */
  constructor(observed, message = MODE_REFUSALS.held) {
    super(message, observed);
  }

  get warn() {
    return true;
  }

  get notice() {
    return this.message;
  }
}

function modeOfRow(row) {
  const label = FOOTER_MODE.exec(row.trim())?.[1];
  if (label === undefined) return null;
  return MODE_OF_FOOTER[label];
}

export function footerMode(screen) {
  const footer = inputBox(String(screen ?? "").split("\n"))?.footer ?? [];
  if (footer.length > FOOTER_ROWS) return null;
  const found = footer.flatMap((row, index) => {
    const mode = modeOfRow(row);
    if (mode === null) return [];
    return [{ mode, index }];
  });
  if (found.length !== 1 || found[0].index < footer.length - 2) return null;
  return found[0].mode;
}

export function pressesTo(current, target) {
  const goal = MODE_CYCLE.indexOf(target);
  if (goal === -1) return null;
  const from = MODE_CYCLE.indexOf(current);
  if (from === -1) return goal + 1;
  return (goal - from + MODE_CYCLE.length) % MODE_CYCLE.length;
}

export const modeRefusal = refusalOf;
