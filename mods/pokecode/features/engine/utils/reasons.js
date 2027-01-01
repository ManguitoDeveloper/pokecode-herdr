const DISMISS = Object.freeze({ key: "dismiss", label: "Dismiss" });

export const REASONS = Object.freeze({
  unanswered: {
    title: "Chat is not answering",
    text: "The chat engine is not running or has stopped answering.",
    action: { key: "restart", label: "Restart chat engine" },
  },
  not_installed: {
    title: "Chat engine not installed",
    text: "PokeCode needs Node 24 or newer and its chat engine, and one of them is missing.",
    action: { key: "install", label: "Show how to install" },
  },
  trust: {
    title: "Folder not trusted",
    text: "Claude Code may not work in this folder yet. Accept the trust question in the terminal, then send again.",
    action: { key: "trust", label: "Open terminal to trust" },
  },
  signed_out: {
    title: "Signed out of Claude",
    text: "Sign in with your Claude subscription in a terminal, then send again.",
    action: { key: "signin", label: "Sign in" },
  },
  api_key: {
    title: "Not using your subscription",
    text: "Remove the API key setting, then sign in. PokeCode only uses a Claude subscription.",
    action: { key: "signin", label: "Sign in" },
  },
  too_many: {
    title: "Too many chats are working",
    text: "The chat engine has no room for another chat. Stop one that is working or waiting for you, or let one finish.",
    action: { key: "again", label: "Try again" },
  },
  elsewhere: {
    title: "Chat open somewhere else",
    text: "This chat is running in another tab.",
    action: { key: "goto", label: "Go to it" },
  },
  outside: {
    title: "Chat open somewhere else",
    text: "This chat is running in another program. Close it there, then try again.",
    action: { key: "again", label: "Try again" },
  },
  untabbed: {
    title: "Chat open somewhere else",
    text: "This chat is already open in the chat engine, without a tab.",
    action: { key: "opentab", label: "Open it" },
  },
  moving: {
    title: "Opening in a terminal",
    text: "Closing the chat first. This takes a few seconds.",
    action: { key: "move", label: "Closing the chat…", disabled: true },
  },
  not_opened: {
    title: "Chat not opened",
    text: "PokeCode could not open that chat. Nothing was started.",
    action: { key: "again", label: "Try again" },
  },
  screen: {
    title: "This command needs a terminal",
    text: 'Only a terminal can show this screen. "Open in terminal" closes this chat first.',
    action: { key: "move", label: "Open in terminal" },
    also: { key: "sendanyway", label: "Send to Claude" },
  },
  background: {
    title: "Background work is still running",
    text: "Opening this chat in a terminal ends that work.",
    action: { key: "move", label: "Open in terminal anyway" },
  },
  claude_start: {
    title: "Claude did not start",
    text: "Claude Code could not start for this chat, so your message was not sent.",
    action: { key: "again", label: "Try again" },
  },
  claude_stopped: {
    title: "Claude stopped",
    text: "Claude Code stopped in the middle of this chat. Send a message to pick it up again.",
    action: DISMISS,
  },
  slow: {
    title: "No answer yet",
    text: "The chat engine is taking longer than usual. Give it a moment.",
    action: DISMISS,
  },
  setting: {
    title: "Setting not changed",
    text: "PokeCode could not change that setting, so this chat keeps the old one.",
    action: DISMISS,
  },
  failed: {
    title: "Something went wrong",
    text: "The chat engine hit a problem. Your chat is still there. Try that again.",
    action: DISMISS,
  },
});

export const RESTART_WARNING = "A chat may still be working. Restarting stops its answer.";

export const INSTALL_STEPS = Object.freeze({
  text: [
    "1. Install Node 24 or newer: brew install node",
    "2. In the PokeCode download folder, run the commands of INSTALL.md, section 2.4.",
    "3. Press Try again.",
  ].join("\n"),
  action: { key: "again", label: "Try again" },
});

const REASON_BY_CODE = Object.freeze({
  too_many: "too_many",
  elsewhere: "elsewhere",
  trust: "trust",
  signed_out: "signed_out",
  api_key: "api_key",
  claude_start: "claude_start",
  claude_stopped: "claude_stopped",
  sdk_missing: "not_installed",
});

const SETTING_OPS = new Set(["model", "effort", "mode"]);

export const PASSING_REASONS = new Set(["slow", "setting", "failed"]);

const REASON_BY_KIND = Object.freeze({
  trust_needed: "trust",
  api_key: "api_key",
  signed_out: "signed_out",
  claude_stopped: "claude_stopped",
});

const NEEDS_SIGN_IN = /sign[- ]?in|log[- ]?in|logged in|authenticat|unauthori[sz]ed|credential/i;

/**
 * @param {{ code?: string, reason?: string } | null | undefined} error
 * @param {string} [op]
 */
export function reasonOfError(error, op) {
  if (Object.hasOwn(REASON_BY_CODE, error?.reason ?? "")) return REASON_BY_CODE[error.reason];
  if (error?.code === "timeout") return "slow";
  if (error?.code !== "engine") return null;
  return SETTING_OPS.has(op) ? "setting" : "failed";
}

/** @param {{ level?: string, kind?: string, text?: string } | null | undefined} notice */
export function reasonOfNotice(notice) {
  if (notice?.level !== "error") return null;
  if (Object.hasOwn(REASON_BY_KIND, notice.kind ?? "")) return REASON_BY_KIND[notice.kind];
  return NEEDS_SIGN_IN.test(String(notice.text)) ? "signed_out" : "failed";
}
