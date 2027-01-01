import { blankPointer, changePointer, readPointer } from "./pointer.mjs";

const SEEN_EVERY_MS = 60 * 1000;
const SEEN_AT_ONCE = new Set(["session-start", "prompt", "stop", "stop-deferred", "stop-failed"]);
const SEEN_WHEN_DUE = new Set([
  "pre-tool",
  "post-tool",
  "tool-failed",
  "task-created",
  "task-completed",
]);

const isDue = (pointer) =>
  typeof pointer?.seen !== "number" || Date.now() - pointer.seen >= SEEN_EVERY_MS;

const isCleared = (event) =>
  !event.agentId && event.event === "session-start" && event.source === "clear";

export const markSeen = (event) => {
  const atOnce = SEEN_AT_ONCE.has(event.event);
  if (!atOnce && !SEEN_WHEN_DUE.has(event.event)) return;
  if (!atOnce && !isDue(readPointer(event.sessionId))) return;
  changePointer(event, (pointer) => ({
    ...(isCleared(event) ? blankPointer(event) : pointer),
    seen: Date.now(),
  }));
};
