import { harnessOf } from "../../../../../shared/lib/harness/harness.js";
import { stripHidden } from "../../../../../shared/utils/file-names.js";

const ANTIGRAVITY = harnessOf("antigravity");
const UNTITLED = "Untitled chat";
const CHATS_SHOWN = 1000;
const readable = (session) =>
  typeof session?.session === "string" && ANTIGRAVITY.resume.id.test(session.session);

const titled = (session) => ({
  ...session,
  title: stripHidden(session.title).trim(),
});

export function antigravityChats({ listOf, rowOf, outcome, requestOutcome }) {
  return {
    title: "Antigravity chats · all folders",
    empty: "No earlier Antigravity chats",
    cap: CHATS_SHOWN,
    request: (context) => ({
      op: "history",
      args: { cwd: context.cwd, harness: ANTIGRAVITY.id },
    }),
    items: (reply) => listOf(reply, "sessions").filter(readable).map(titled),
    rowOf: (session, context) => rowOf({ ...session, title: session.title || UNTITLED }, context),
    pick: (row, context) => {
      if (row.source.session === context.current) return outcome({});
      return requestOutcome("open", {
        cwd: context.cwd,
        resume: row.source.session,
        title: row.label === UNTITLED ? null : row.label,
        harness: ANTIGRAVITY.id,
      });
    },
  };
}
