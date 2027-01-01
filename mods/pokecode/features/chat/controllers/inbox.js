/** @import { Chat } from "../chat.js" */
import { ScrollHandle } from "gpui-base";
import { harnessIn } from "../utils/harness.js";
import { historyScope, tabScope } from "../utils/scope.js";

/** @param {Chat} chat */
export function holdProgressScroll(chat) {
  const key = chat.props.progress?.key ?? "";
  if (!chat.progressScrolls.has(key)) chat.progressScrolls.set(key, ScrollHandle.new());
}

/** @param {Chat} chat */
export function takeInbox(chat) {
  const inbox = chat.props.inbox;
  if (!chat.history || !inbox || !(inbox.seq > chat.inboxSeq)) return;
  chat.inboxSeq = inbox.seq;
  if (inbox.action === "history" && harnessIn(chat.derive()).resume !== null)
    chat.history.toggle(historyScope(chat));
  if (inbox.action === "tab-menu" && !chat.tabMenu.isOpen()) chat.tabMenu.open(tabScope(chat));
  if (inbox.action === "radio-focus") chat.claimRadioFocus();
}

/** @param {Chat} chat */
export function pickTab(chat, action) {
  const { handlers = {} } = chat.props;
  const open = action.type === "chat" ? handlers.newChatIn : handlers.openTab;
  open?.(action.args);
}
