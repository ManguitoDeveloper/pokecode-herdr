/** @import { Chat } from "../chat.js" */
import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { TYPE } from "../../../shared/theme/tokens.js";
import { textOf } from "../../../shared/ui/text.js";
import { COPY, END_HEIGHT, HEAD_ROWS, READING_PAD } from "../chat.constants.js";
import { itemContext } from "../controllers/item-context.js";
import { mediaTick } from "../controllers/media.js";
import { dropStale, holdFrom, onHold } from "../controllers/selection.js";
import { trackTail } from "../controllers/sync.js";
import { loadEarlier, onViewportWheel, onWheel, restick } from "../controllers/wheel.js";
import { freshCount, windowOf } from "../utils/items.js";
import { newMessagePill } from "./status-lines.js";
import { ITEM_GAP, renderItem } from "./cards.js";

/** @param {Chat} chat */
function row(chat, item, context) {
  const entity = chat.rows.entity(item.id);
  if (entity === null) chat.signal.fire();
  return v_flex()
    .id(`chat-row-${item.id}`)
    .flex_none()
    .on_size_change((size) => chat.ui.heights.set(item.id, size.height))
    .child(entity ?? renderItem(item, context));
}

/** @param {Chat} chat */
export function transcript(chat, view, paint) {
  const { t } = paint;
  const windowed = windowOf(chat, view);
  if (chat.ui.stuck) chat.ui.floorId = windowed.items[0]?.id ?? null;
  const earlier = windowed.hidden > 0 || view.chat.more === true;
  const context = itemContext(chat, view);
  mediaTick(chat, view, windowed.items);
  trackTail(chat, view.items);
  dropStale(chat, windowed.items);
  if (chat.ui.stuck && !chat.ui.selecting)
    chat.scroll.scroll_to_item(HEAD_ROWS + windowed.items.length);
  const fresh = freshCount(view.items, chat.ui.seenId);
  const showPill = (!chat.ui.stuck || chat.ui.selecting) && fresh > 0;
  const headRow = () => {
    const measure = (size) => {
      chat.ui.head = size.height;
    };
    if (earlier) {
      return textOf(paint.fonts, "body", TYPE.body.meta + 0.5, t.cyan, COPY.earlier)
        .id("chat-earlier")
        .flex_none()
        .py(4)
        .text_center()
        .cursor_pointer()
        .on_size_change(measure)
        .on_click((_event, cx) => loadEarlier(chat, view, windowed.hidden, cx));
    }
    return textOf(paint.fonts, "body", TYPE.body.meta, t.t3, COPY.start)
      .id("chat-start")
      .flex_none()
      .py(4)
      .text_center()
      .on_size_change(measure);
  };
  return v_flex()
    .id("chat-viewport")
    .relative()
    .flex_1()
    .min_h_0()
    .on_size_change((size) => {
      chat.ui.viewHeight = size.height;
    })
    .on_scroll_wheel((event, cx) => onViewportWheel(chat, event, cx))
    .on_mouse_down("left", (_event, cx) => onHold(chat, true, cx))
    .on_window_mouse_move((event, cx) => holdFrom(chat, event, cx))
    .on_window_mouse_up("left", (_event, cx) => onHold(chat, false, cx))
    .child(
      v_flex()
        .id(`chat-scroll-${chat.ui.pass}`)
        .size_full()
        .px(READING_PAD.x)
        .py(READING_PAD.y)
        .gap(ITEM_GAP)
        .overflow_y_scrollbar()
        .track_scroll(chat.scroll)
        .on_scroll_wheel((event, cx) => onWheel(chat, event, cx))
        .child(headRow())
        .children(windowed.items.map((item) => row(chat, item, context)))
        .child(div().id("chat-end").flex_none().h(END_HEIGHT))
    )
    .when(showPill, (el) => el.child(newMessagePill(paint, fresh, (cx) => restick(chat, cx))));
}
