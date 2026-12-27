/** @import { Chat } from "../chat.js" */
import { div } from "gpui-kit";
import { insetsOf, isGame, stylePanel } from "../../../shared/ui/style-kit.js";
import { SIZES } from "../../../shared/theme/tokens.js";
import { HISTORY_INSET, HISTORY_WIDTH, TAB_MENU_GAP } from "../chat.constants.js";
import { MENU_WIDTH, menuLeft } from "./tab-menu.js";
import { galleryOverlay } from "./images/images.view.js";
import { addButtonBox } from "./chips.js";

/** @param {Chat} chat */
export function galleryView(chat, paint, rect) {
  const { gallery } = chat;
  const handlers = {
    close: () => gallery.close(),
    step: (delta, cx) => gallery.step(delta, cx),
    workbench: () => gallery.workbench(),
    finder: () => gallery.reveal(),
    key: (event, cx) => gallery.key(event, cx),
  };
  return galleryOverlay({
    state: gallery.state(),
    media: chat.media,
    paint,
    look: chat.props.look,
    rect,
    focus: gallery.focus,
    handlers,
  });
}

/** @param {Chat} chat */
export function tabMenuDropdown(chat, chips, rect, paint) {
  const box = addButtonBox(chips, rect.width);
  const room = insetsOf(paint.style, paint.frame);
  const left = menuLeft(box.left, rect.width - room.left - room.right);
  return div()
    .id("chat-tab-menu")
    .absolute()
    .left(left)
    .top(box.top + box.height + TAB_MENU_GAP)
    .w(MENU_WIDTH)
    .child(chat.tabMenu.view(chat.props.look));
}

export function historyShell(paint, width) {
  const shell = div().id("chat-history-dropdown");
  if (isGame(paint.style)) return shell;
  return stylePanel(shell, paint, { token: "glassChat", radius: SIZES.radius.card, width });
}

/** @param {Chat} chat */
export function historyDropdown(chat, paint, rect) {
  const width = Math.min(HISTORY_WIDTH, rect.width - 2 * HISTORY_INSET);
  return historyShell(paint, width)
    .absolute()
    .top(SIZES.chat.tabs + SIZES.chat.context)
    .right(HISTORY_INSET)
    .w(width)
    .child(chat.history.view(chat.props.look));
}
