import { STATES } from "../utils/screen-state.js";

export const COMMAND_WINDOW_MS = 5000;

const SHOW = "show";
const HIDE = "hide";

export const FLIP = Object.freeze({ show: SHOW, hide: HIDE });

export function createFlip({ now = Date.now, windowMs = COMMAND_WINDOW_MS } = {}) {
  const sentAt = new Map();
  const automatic = new Set();

  return {
    commandSent(address, text) {
      if (
        String(text ?? "")
          .trim()
          .startsWith("/")
      )
        sentAt.set(address, now());
    },
    manual(address) {
      sentAt.delete(address);
      automatic.delete(address);
    },
    observe(address, state) {
      if (state === STATES.dialog) {
        const at = sentAt.get(address);
        sentAt.delete(address);
        if (at === undefined || now() - at > windowMs || automatic.has(address)) return null;
        automatic.add(address);
        return SHOW;
      }
      if (state === STATES.input && automatic.delete(address)) return HIDE;
      return null;
    },
  };
}
