const CALL = /^step:(\d+):call:(\d+)$/;
const WITHOUT_STEP = new Set(["error", "compact"]);

export const callId = (reply, index) => `step:${reply}:call:${index}`;

function placeOf(id) {
  const [, reply, index] = CALL.exec(id) ?? [];
  return { reply: Number(reply), step: Number(reply) + 1 + Number(index) };
}

function unanswered(item) {
  if (item.running !== true) return false;
  return item.type === "agent" ? !item.helper : item.output === null;
}

function unansweredIn(items) {
  const found = [];
  let reply = null;
  for (let at = items.length - 1; at >= 0; at -= 1) {
    const item = items[at];
    if (WITHOUT_STEP.has(item.type)) continue;
    if (item.type !== "tool" && item.type !== "agent") break;
    const place = placeOf(item.id);
    if (reply !== null && place.reply !== reply) break;
    reply = place.reply;
    if (unanswered(item)) found.unshift(item.id);
  }
  return found;
}

export function createCallQueue(seeds) {
  let queue = unansweredIn(seeds);
  const answered = new Map();

  function open(ids) {
    queue = ids;
    answered.clear();
  }

  function answerFor(step) {
    if (answered.has(step)) return answered.get(step);
    if (queue.length === 0 || step < placeOf(queue[0]).step) return null;
    const id = queue.shift();
    answered.set(step, id);
    return id;
  }

  return { open, answerFor };
}
