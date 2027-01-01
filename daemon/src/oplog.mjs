import { REASON_BY_NOTICE_KIND } from "./reasons.mjs";

const QUIET_WHEN_OK = new Set([
  "list",
  "watch",
  "unwatch",
  "more",
  "commands",
  "models",
  "history",
  "prompts",
  "seen",
  "tail",
  "untail",
  "usage",
  "watchUsage",
  "hold",
  "presence",
  "withdraw",
]);
const IN_FLIGHT = new Set(["starting", "working", "blocked"]);

export function createOpLog({ journal, records }) {
  const stateOf = (chat) =>
    (typeof chat === "string" && Object.hasOwn(records, chat) && records[chat].state) || "none";
  const write = (action, code, chat) => journal.write({ action, code, chat, state: stateOf(chat) });

  return {
    op(msg, failed) {
      if (failed === null && QUIET_WHEN_OK.has(msg.op)) return;
      write(msg?.op, failed === null ? "ok" : (failed.reason ?? failed.code), msg?.chat);
    },
    notice({ level, kind, chat }) {
      if (level !== "error") return;
      write("claude", REASON_BY_NOTICE_KIND[kind] ?? "unknown", chat);
    },
    interrupted() {
      const lost = Object.keys(records).filter((chat) => IN_FLIGHT.has(records[chat].state));
      return () => {
        for (const chat of lost) write("restart", "turn_lost", chat);
      };
    },
    event: (action, code = "ok") => write(action, code),
    held: (code, state, chat) => journal.write({ action: "hold", code, state, chat }),
  };
}
