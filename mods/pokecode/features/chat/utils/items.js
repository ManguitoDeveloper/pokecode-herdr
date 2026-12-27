/** @import { Chat } from "../chat.js" */
import {
  LIGHT_ITEMS,
  LIGHT_WEIGHT,
  TEXT_WEIGHT_CHARS,
  TEXT_WEIGHT_MAX,
} from "../chat.constants.js";

function byTurns(items, turns) {
  let seen = 0;
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (items[index].type !== "user") continue;
    seen += 1;
    if (seen === turns) return { items: items.slice(index), hidden: index };
  }
  return { items, hidden: 0 };
}

export function itemWeight(item) {
  if (LIGHT_ITEMS.has(item.type)) return LIGHT_WEIGHT;
  if (item.type !== "text") return 1;
  return 1 + Math.min(TEXT_WEIGHT_MAX, (item.md ?? "").length / TEXT_WEIGHT_CHARS);
}

export function capStart(items, cap) {
  let weight = 0;
  for (let index = items.length - 1; index >= 0; index -= 1) {
    weight += itemWeight(items[index]);
    if (weight > cap && index < items.length - 1) return index + 1;
  }
  return 0;
}

export function windowItems(items, turns, { cap = Infinity, floorId = null } = {}) {
  const held = floorId === null ? -1 : items.findIndex((item) => item.id === floorId);
  if (held >= 0) return { items: items.slice(held), hidden: held };
  const windowed = byTurns(items, turns);
  const start = capStart(windowed.items, cap);
  if (start === 0) return windowed;
  return { items: windowed.items.slice(start), hidden: windowed.hidden + start };
}

export function freshCount(items, seenId) {
  if (seenId === null) return 0;
  const at = items.findLastIndex((item) => item.id === seenId);
  if (at < 0) return 0;
  return items.length - at - 1;
}

export function lastIdOf(items) {
  return items[items.length - 1]?.id ?? null;
}

/** @param {Chat} chat */
export function windowOf(chat, view) {
  return windowItems(view.items, chat.ui.turns, {
    cap: chat.ui.cap,
    floorId: chat.ui.stuck ? null : chat.ui.floorId,
  });
}
