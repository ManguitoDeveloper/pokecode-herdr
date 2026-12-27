/** @import { Chat } from "../chat.js" */
import { lastIdOf } from "../utils/items.js";
import { copiedText } from "../utils/plain-markdown.js";

/** @param {Chat} chat */
function settle(chat, cx) {
  const { ui } = chat;
  const was = ui.selecting;
  ui.selecting = ui.selection !== null || ui.held;
  if (!was && ui.selecting && ui.stuck) ui.seenId = lastIdOf(chat.derive().items);
  if (was && !ui.selecting) cx.notify();
}

/** @param {Chat} chat */
export function onSelect(chat, pick, selection, cx) {
  const { ui } = chat;
  if (selection === null) {
    if (ui.selection?.view !== pick.view) return;
    ui.selection = null;
    settle(chat, cx);
    return;
  }
  ui.selection = {
    id: pick.id,
    view: pick.view,
    text: copiedText(selection.text),
    position: selection.position ?? null,
  };
  settle(chat, cx);
}

/** @param {Chat} chat */
export function onHold(chat, held, cx) {
  if (chat.ui.held === held) return;
  chat.ui.held = held;
  settle(chat, cx);
}

/** @param {Chat} chat */
export function holdFrom(chat, event, cx) {
  onHold(chat, event.pressed_button === "left", cx);
}

/** @param {Chat} chat */
export function dropStale(chat, items) {
  const { ui } = chat;
  if (ui.selection === null) return;
  if (items.some((item) => item.id === ui.selection.id)) return;
  ui.selection = null;
  ui.selecting = ui.held;
}

/** @param {Chat} chat */
export function selectedIn(chat, id) {
  return chat.ui.selection?.id === id ? chat.ui.selection : null;
}
