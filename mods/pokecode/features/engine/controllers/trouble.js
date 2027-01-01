import { PASSING_REASONS, REASONS, reasonOfError } from "../utils/reasons.js";

const CARD_OPS = new Set([
  "open",
  "send",
  "bash",
  "watch",
  "answer",
  "interrupt",
  "release",
  "model",
  "effort",
  "mode",
  "context",
]);

const keyOf = (args) => args?.chat ?? null;

export function createTrouble(wake) {
  const found = new Map();

  function drop(chat) {
    if (found.delete(chat)) wake(["status"]);
  }

  return {
    of: (chat) => found.get(chat) ?? found.get(null) ?? null,
    drop(chat) {
      drop(chat);
      drop(null);
    },
    done(op, args) {
      if (!CARD_OPS.has(op)) return;
      drop(keyOf(args));
      drop(null);
    },
    failed(op, args, error) {
      const reason = reasonOfError(error, op);
      if (reason === null) return error;
      if (!PASSING_REASONS.has(reason)) error.message = REASONS[reason].title;
      if (!CARD_OPS.has(op)) return error;
      const { where, terminal, chat } = error;
      found.set(keyOf(args), { reason, op, args, where, terminal, chat });
      wake(["status"]);
      return error;
    },
    working: (chat) => drop(chat),
    linkUp() {
      for (const [chat, entry] of found) if (PASSING_REASONS.has(entry.reason)) drop(chat);
    },
  };
}
