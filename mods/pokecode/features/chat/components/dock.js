/** @import { Chat } from "../chat.js" */
import { v_flex } from "gpui-base";
import { DOCK_GAP, DOCK_PAD } from "../../../shared/ui/composer-box.js";
import { renderUsageBanner } from "../../usage/components/card.js";
import { statusKind } from "../chat.model.js";
import { act, askOf, askState, moveAsk, showRequest } from "../controllers/asks.js";
import { usageState } from "../utils/page-state.js";
import { blockedLine, downLine, notFollowingLine, staleLine, workingLine } from "./status-lines.js";
import { renderAsk } from "./ask-cards.js";
import { walkOverhang } from "./cards.js";

/** @param {Chat} chat */
export function dock(chat, view, paint) {
  const { handlers = {} } = chat.props;
  const line = statusKind(view.connected, view.meta);
  const ask = askOf(chat, view);
  const lines = {
    down: () => downLine(paint, view, handlers),
    blocked: () => blockedLine(paint, (cx) => showRequest(chat, handlers, cx)),
    working: () => workingLine(paint, view, chat.props.look, Date.now(), chat.props.walker),
  };
  const banner = renderUsageBanner(usageState(chat, paint), {
    open: (cx) => handlers.page?.("usage", cx),
    dismiss: (tier, cx) => handlers.dismiss?.(tier, cx),
  });
  const overhang = line === "working" ? walkOverhang(view.chip?.mascot, paint.reduceMotion) : 0;
  const askHandlers = {
    move: (index, cx) => moveAsk(chat, index, cx),
    act: (action, cx) => act(chat, view, ask, action, cx),
  };
  return v_flex()
    .flex_none()
    .px(DOCK_PAD)
    .pb(DOCK_GAP)
    .gap(DOCK_GAP)
    .when(overhang > 0, (el) => el.pt(overhang))
    .when(ask !== null, (el) =>
      el.child(renderAsk({ ...askState(chat, view, ask), mascot: view.chip?.mascot }, askHandlers))
    )
    .when(view.stale !== null && !view.tailBlocked, (el) => el.child(staleLine(paint, view.stale)))
    .when(view.tailBlocked === true && line !== "down", (el) =>
      el.child(notFollowingLine(paint, handlers))
    )
    .when(line !== null, (el) => el.child(lines[line]()))
    .child(banner);
}
