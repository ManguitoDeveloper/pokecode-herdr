import { cardMenu, hasCardMenu } from "../utils/card-menu.js";

export function withCardMenu(card, item, context) {
  const open = context.handlers?.menu;
  if (open === undefined || !hasCardMenu(item.type)) return card;
  return card.on_mouse_down("right", (event, cx) => {
    const items = cardMenu(item, context);
    if (items.length === 0) return;
    cx.stop_propagation();
    open(event.position, items, cx);
  });
}
