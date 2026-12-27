/** @import { Chat } from "../chat.js" */
import { EMPTY_VIEW } from "../chat.model.js";
import { NO_HISTORY_SCOPE } from "../chat.constants.js";

/** @param {Chat} chat */
export function shownView(chat) {
  return chat.props.view ?? EMPTY_VIEW;
}

/** @param {Chat} chat */
export function historyScope(chat) {
  return chat.props.history ?? NO_HISTORY_SCOPE;
}

/** @param {Chat} chat */
export function tabScope(chat) {
  const { space, folder } = shownView(chat);
  return {
    cwd: folder || historyScope(chat).cwd,
    space: space?.id ?? null,
    machine: space?.machine ?? null,
  };
}
