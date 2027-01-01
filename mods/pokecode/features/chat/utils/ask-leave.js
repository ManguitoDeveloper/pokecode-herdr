import { onLastPage } from "./ask-pages.js";

const leaveHint = (keys) =>
  Object.freeze({ action: "local:leave", keys: Object.freeze(keys), label: "Message box" });

export const leaves = (state, key) => key === "back" || (key === "tab" && onLastPage(state));

export function withLeaveHint(entries, state, choosing) {
  const byTab = choosing && onLastPage(state);
  const kept = byTab ? entries.filter((entry) => entry.action !== "local:page") : entries;
  return [...kept, leaveHint(byTab ? ["tab"] : ["⇧", "tab"])];
}
