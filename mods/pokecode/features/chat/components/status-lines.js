import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { inFont } from "../../../shared/ui/bands.js";
import { SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { textOf } from "../../../shared/ui/text.js";
import { CONTEXT_PILL_HEIGHT, COPY, LINE_HEIGHT } from "../chat.constants.js";
import { canStop, harnessIn } from "../utils/harness.js";
import { renderWorking } from "./cards.js";
import { dot } from "./buttons.js";

export function newMessagePill(paint, count, press) {
  const { t, fonts } = paint;
  return div()
    .absolute()
    .bottom(10)
    .left(0)
    .right(0)
    .flex()
    .justify_center()
    .child(
      inFont(div(), fonts.body)
        .id("chat-new-messages")
        .h(CONTEXT_PILL_HEIGHT)
        .px(14)
        .flex()
        .items_center()
        .rounded(SIZES.radius.pill)
        .bg(t.blue)
        .text_size(TYPE.body.name - 1)
        .font_medium()
        .text_color(t.onAccent)
        .cursor_pointer()
        .on_click((_event, cx) => press(cx))
        .child(COPY.fresh(count))
    );
}

function lineShell() {
  return h_flex().w_full().flex_none().h(LINE_HEIGHT).items_center().gap(8).px(4);
}

export function workingLine(paint, view, look, now, walker) {
  const working = view.meta.working ?? { verb: null, since: null };
  return lineShell().child(
    div()
      .flex_1()
      .min_w_0()
      .child(
        renderWorking(working, {
          look,
          now,
          walker,
          mascot: view.chip?.mascot,
          stoppable: canStop(harnessIn(view)),
        })
      )
  );
}

export function blockedLine(paint, press) {
  const { t, fonts } = paint;
  return lineShell()
    .id("chat-blocked-line")
    .cursor_pointer()
    .rounded(SIZES.radius.control)
    .hover((s) => s.bg(t.hover))
    .accessibility_label(`${COPY.blocked.label} ${COPY.blocked.text}, ${COPY.blocked.action}`)
    .on_click((_event, cx) => press(cx))
    .child(dot(t.red))
    .child(
      textOf(fonts, "body", TYPE.body.name, t.red, COPY.blocked.label).font_medium().flex_none()
    )
    .child(
      textOf(fonts, "body", TYPE.body.name, t.t3, COPY.blocked.text).flex_1().min_w_0().truncate()
    )
    .child(textOf(fonts, "body", TYPE.body.meta, t.cyan, COPY.blocked.action).flex_none());
}

export function staleLine(paint, at) {
  const { t, fonts } = paint;
  return lineShell()
    .id("chat-stale-line")
    .child(dot(t.amber))
    .child(textOf(fonts, "body", TYPE.body.name, t.amber, COPY.stale.text(at)).flex_none())
    .child(
      textOf(fonts, "body", TYPE.body.meta, t.t3, COPY.stale.hint).flex_1().min_w_0().truncate()
    );
}

function retryLine(paint, { id, retryId, text, aside = null, retry }, handlers) {
  const { t, fonts } = paint;
  return lineShell()
    .id(id)
    .child(dot(t.red))
    .child(textOf(fonts, "body", TYPE.body.name, t.red, text).flex_1().min_w_0().truncate())
    .when(aside !== null, (el) =>
      el.child(textOf(fonts, "mono", TYPE.mono.chip, t.t3, aside).flex_none())
    )
    .child(
      textOf(fonts, "body", TYPE.body.name, t.cyan, retry)
        .id(retryId)
        .flex_none()
        .cursor_pointer()
        .on_click((_event, cx) => handlers.retry?.(cx))
    );
}

export function downLine(paint, view, handlers) {
  return retryLine(
    paint,
    {
      id: "chat-link-lost",
      retryId: "chat-retry",
      text: COPY.lost.banner,
      aside: COPY.link(view.transport),
      retry: COPY.lost.retry,
    },
    handlers
  );
}

export function notFollowingLine(paint, handlers) {
  return retryLine(
    paint,
    {
      id: "chat-not-following",
      retryId: "chat-not-following-retry",
      text: COPY.notFollowing.banner,
      retry: COPY.notFollowing.retry,
    },
    handlers
  );
}
