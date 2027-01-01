import { modPath } from "../../shared/assets/assets.js";

export const PLACEHOLDER = "Message Claude…";
export const DEFAULT_PASTE_DIR = "~/.local/state/pokecode/pokecode/paste";
export const PROMPT_SOURCES = ["pokecode", "claude"];
export const NO_LINK = "The chat engine is not connected";
export const NOT_SENT = "Your message was not sent.";
export const UNSENT_HINT = "Press the Down arrow to get your unsent message back.";
export const TICK_MS = 300;
export const AWAY_TICK_MS = 1000;
export const FOCUS_DELAY_MS = 50;
export const CARET_KEYS = new Set(["left", "right", "home", "end"]);
export const CARET_DELAY_MS = 30;
export const CACHED_OPS = new Set(["commands", "models"]);
export const CURRENT_OF = { model: "model", effort: "effort", mode: "mode" };
export const SETTING_OF = { model: "model", effort: "effort", mode: "mode" };
export const VALUE_OF = { model: "model", effort: "level", mode: "mode" };
export const DEFAULT_MODEL = "default";
export const SETTING_NOTES = Object.freeze({
  queued: "Effort changes after this turn",
});
export const MODEL_FALLBACK = "Model";
export const EFFORT_FALLBACK = "Effort";
export const MODE_FALLBACK = "Mode";
export const REOPEN_GUARD_MS = 250;
export const COMPOSER_PILL_HEIGHT = 26;
export const PLACEHOLDER_HEIGHT = 24;
export const DISABLED_OPACITY = 0.5;
export const PILL_ICON = 13;
export const CLOCK = "mods/workspace-chrome/clock.svg";
export const PREVIEW_DIR = ".cache/attach-thumbs";
export const TOOLS_DIR = modPath("tools/media");
export const SEND_GLYPH = { stop: "■", send: "↑", off: "↑" };
export const SEND_FILL = { stop: "amber", send: "blue", off: "raise2" };
export const SEND_INK = { stop: "onAccent", send: "onAccent", off: "t3" };
export const KEY_ACTIONS = {
  enter: "wrapEnter",
  escape: "escape",
  up: "recallUp",
  down: "recallDown",
  tab: "onTab",
};
export const NOT_RESENT =
  "The box no longer holds that message with the same pictures and files, so nothing was sent.";
export const OTHER_CHAT = "That message belongs to another chat, so nothing was sent.";
export const CANNOT_SEND = "This chat cannot take a message right now, so nothing was sent.";
