import { DEFAULT_HARNESS } from "./harness-id.mjs";

const FAST_OPS = new Set(["answer", "interrupt", "dequeue", "seen"]);
const HARNESS_LIST_OPS = new Set(["models", "history"]);
const PROBE_OPS = new Set(["commands", "models"]);
const WATCH_OPS = new Set(["watch", "unwatch", "more"]);
const TAIL_OPS = new Set(["tail", "untail"]);
const STARTING_OPS = new Set(["send", "bash"]);

const GLOBAL_LANE = "global";
const PROBE_LANE = "probe";

const stringOr = (value) => (typeof value === "string" ? value : null);

function otherHarness({ op, harness }) {
  if (!HARNESS_LIST_OPS.has(op)) return null;
  return harness === DEFAULT_HARNESS ? null : stringOr(harness);
}

export function createLanes() {
  const tails = new Map();
  const starting = new Map();

  function laneOf(message) {
    if (message === null || typeof message !== "object") return GLOBAL_LANE;
    const { op } = message;
    const chat = stringOr(message.chat);
    const key = stringOr(message.key);
    const harness = otherHarness(message);
    if (harness !== null) return `catalog:${harness}`;
    if (PROBE_OPS.has(op)) return PROBE_LANE;
    if (WATCH_OPS.has(op) && chat !== null) return `watch:${chat}`;
    if (TAIL_OPS.has(op) && key !== null) return `watch:${key}`;
    if (chat === null) return GLOBAL_LANE;
    if (FAST_OPS.has(op) && !starting.has(chat)) return `fast:${chat}`;
    return `chat:${chat}`;
  }

  function startingChat(message) {
    if (message === null || typeof message !== "object" || !STARTING_OPS.has(message.op))
      return null;
    return stringOr(message.chat);
  }

  function hold(chat) {
    if (chat !== null) starting.set(chat, (starting.get(chat) ?? 0) + 1);
  }

  function release(chat) {
    if (chat === null) return;
    const left = starting.get(chat) - 1;
    if (left > 0) starting.set(chat, left);
    else starting.delete(chat);
  }

  function submit(message, after, run) {
    const lane = laneOf(message);
    const chat = startingChat(message);
    hold(chat);
    const next = (tails.get(lane) ?? after).then(() => {
      release(chat);
      return run();
    });
    tails.set(lane, next);
    next.then(() => {
      if (tails.get(lane) === next) tails.delete(lane);
    });
    return next;
  }

  return { submit, laneOf };
}
