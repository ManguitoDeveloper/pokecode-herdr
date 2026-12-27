/** @import { Chat } from "../chat.js" */
import { COPIED_MS } from "../chat.constants.js";
import { awaitsEcho, canType, harnessIn } from "../utils/harness.js";
import { filesContext, mediaContext } from "./media.js";
import { fire } from "./request.js";
import { openChatMenu } from "./context-menu.js";
import { onSelect } from "./selection.js";

/** @param {Chat} chat */
function repaintRow(chat, id, cx) {
  const entity = chat.rows.entity(id);
  if (chat.ui.stuck) chat.repaint();
  if (entity === null) {
    cx.notify();
    return;
  }
  chat.host.notify(entity);
}

/** @param {Chat} chat */
export function itemLocal(chat) {
  const local = { hovered: null, copied: null, handlers: {} };
  local.handlers.toggle = (id, cx) => {
    const open = chat.expanded.has(id);
    if (open) chat.expanded.delete(id);
    if (!open) chat.expanded.add(id);
    repaintRow(chat, id, cx);
  };
  local.handlers.hover = (id, hovered, cx) => {
    if (!hovered && local.hovered !== id) return;
    const next = hovered ? id : null;
    if (local.hovered === next) return;
    local.hovered = next;
    repaintRow(chat, id, cx);
  };
  local.handlers.copied = (id, cx) => {
    local.copied = id;
    repaintRow(chat, id, cx);
    cx.timer.after(COPIED_MS, (later) => {
      if (local.copied !== id) return;
      local.copied = null;
      repaintRow(chat, id, later);
    });
  };
  return local;
}

/** @param {Chat} chat */
export function itemContext(chat, view, local = itemLocal(chat)) {
  const { link, handlers = {}, look } = chat.props;
  const repaint = { notify: () => chat.repaint() };
  return {
    look,
    mascot: view.mascot ?? view.chip?.mascot,
    media: mediaContext(chat, view),
    files: filesContext(chat),
    readOnly: !canType(harnessIn(view)),
    awaitsEcho: (item) => awaitsEcho(view, item, Date.now()),
    now: Date.now(),
    expanded: chat.expanded,
    get copied() {
      return local.copied;
    },
    get hovered() {
      return local.hovered;
    },
    get selection() {
      return chat.ui.selection;
    },
    owner: chat.props.owner ?? null,
    handlers: {
      ...local.handlers,
      select: (pick, selection) => onSelect(chat, pick, selection, repaint),
      menu: (at, items) => openChatMenu(chat, at, items, repaint),
      reuse: (text, cx, images, id) => handlers.reuse?.(text, cx, images, id),
      unqueue: (id) => handlers.unqueue?.(id),
      sendNow: (id) => handlers.sendNow?.(id),
      dequeue: (id) => fire(link, "dequeue", { chat: view.chatId, id }),
      openAgent: (item, cx) => handlers.openAgent?.(item, cx),
    },
  };
}
