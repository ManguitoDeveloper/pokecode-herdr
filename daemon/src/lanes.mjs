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
  const running = new Map();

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

  function count(counts, chat, by) {
    if (chat === null) return;
    const left = (counts.get(chat) ?? 0) + by;
    if (left > 0) counts.set(chat, left);
    else counts.delete(chat);
  }

  const overtakes = (message) => message?.op === "close" && running.has(stringOr(message.chat));

  function submit(message, after, run) {
    const lane = laneOf(message);
    const chat = startingChat(message);
    count(starting, chat, 1);
    const earlier = tails.get(lane);
    const ahead = overtakes(message);
    const next = (ahead ? after : (earlier ?? after)).then(() => {
      count(starting, chat, -1);
      count(running, chat, 1);
      return Promise.resolve(run()).finally(() => count(running, chat, -1));
    });
    queue(lane, ahead ? Promise.all([earlier, next]) : next);
    return next;
  }

  function queue(lane, tail) {
    tails.set(lane, tail);
    tail.then(() => {
      if (tails.get(lane) === tail) tails.delete(lane);
    });
  }

  return { submit, laneOf };
}
