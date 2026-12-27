/** @import { Chat } from "../chat.js" */
import { menuKeyStep, openMenu } from "../../../shared/utils/menu-state.js";

/** @param {Chat} chat */
export function openChatMenu(chat, at, items, cx) {
  chat.menu = openMenu(at, items);
  if (chat.menu === null) return;
  chat.menuFocus.focus();
  cx.notify();
}

/** @param {Chat} chat */
export function pickChatMenu(chat, item, cx) {
  chat.menu = null;
  item.run(cx);
  cx.notify();
}

/** @param {Chat} chat */
export function keyChatMenu(chat, event, cx) {
  const step = menuKeyStep(chat.menu, event);
  if (!step.handled) return;
  cx.stop_propagation();
  chat.menu = step.next;
  step.pick?.run(cx);
  cx.notify();
}

/** @param {Chat} chat */
export function dismissChatMenu(chat, cx) {
  if (chat.menu === null) return;
  chat.menu = null;
  cx.notify();
}
