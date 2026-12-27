const DEFAULT_FRAME_MS = 50;

export function createFrames({
  frameMs = DEFAULT_FRAME_MS,
  emit,
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  const slots = new Map();

  function send(slot) {
    if (slot.timer !== null) clearTimer(slot.timer);
    slot.timer = null;
    if (slot.text === "") return;
    const text = slot.text;
    slot.text = "";
    slot.last = now();
    emit({ ev: "delta", chat: slot.chat, id: slot.id, text });
  }

  function delta(chat, id, text) {
    const key = `${chat}\u0000${id}`;
    const slot = slots.get(key) ?? { chat, id, text: "", last: -Infinity, timer: null };
    slots.set(key, slot);
    slot.text += text;
    if (slot.timer !== null) return;
    const wait = slot.last + frameMs - now();
    if (wait <= 0) {
      send(slot);
      return;
    }
    slot.timer = setTimer(() => send(slot), wait);
  }

  function flush(chat) {
    for (const [key, slot] of slots) {
      if (chat !== undefined && slot.chat !== chat) continue;
      send(slot);
      slots.delete(key);
    }
  }

  function push(chat, event) {
    if (event.ev === "delta") {
      delta(chat, event.id, event.text);
      return;
    }
    flush(chat);
    emit({ ...event, chat });
  }

  function dispose() {
    for (const slot of slots.values()) {
      if (slot.timer !== null) clearTimer(slot.timer);
    }
    slots.clear();
  }

  return { push, flush, dispose };
}
