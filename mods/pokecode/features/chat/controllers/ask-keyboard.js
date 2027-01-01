/** @import { Chat } from "../chat.js" */
import { homeCursor } from "./ask-state.js";

/** @param {Chat} chat */
export function leaveAsk(chat, view, ask, cx) {
  if (chat.askUi.stage === "choose") homeCursor(chat, view, ask);
  chat.props.handlers?.focusComposer?.(cx);
  cx.notify();
}
