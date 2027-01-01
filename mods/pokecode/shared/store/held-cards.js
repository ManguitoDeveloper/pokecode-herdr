const HELD_PREFIX = "term-";
export const HELD_TOPIC = "held";

export const isHeldKey = (key) => typeof key === "string" && key.startsWith(HELD_PREFIX);

const endedOf = (ask, why, by) => ({
  id: ask.id,
  session: ask.session,
  pane: ask.pane,
  tab: ask.tab,
  why,
  by,
  at: Date.now(),
});

export function noteAsked(state, chat) {
  state.ended.delete(chat);
  return [HELD_TOPIC];
}

export function noteEnded(state, chat, ask, event) {
  state.ended.set(chat, endedOf(ask, event.why ?? "answered", event.by ?? null));
  return [HELD_TOPIC];
}

export function dropHeld(state) {
  const topics = [];
  for (const [chat, entry] of state.chats) {
    if (!isHeldKey(chat) || entry.asks.length === 0) continue;
    for (const ask of entry.asks) noteEnded(state, chat, ask, { why: "lost" });
    entry.asks = [];
    entry.rev += 1;
    topics.push(`chat:${chat}`, HELD_TOPIC);
  }
  return topics;
}

export function dismissEnded(state, chat) {
  return state.ended.delete(chat) ? [HELD_TOPIC] : [];
}

export function heldAsks(state) {
  const found = [];
  for (const [chat, entry] of state?.chats ?? []) {
    if (isHeldKey(chat)) for (const ask of entry.asks) found.push({ chat, ask });
  }
  return found;
}
