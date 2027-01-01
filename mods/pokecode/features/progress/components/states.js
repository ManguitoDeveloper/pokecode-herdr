import { image } from "gpui-kit";
import { Button, h_flex, v_flex } from "gpui-base";
import { SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { textOf } from "../../../shared/ui/text.js";
import { MESSAGES, SILENT_FIXES } from "../utils/copy.js";
import { heading, hint } from "./tables.js";

const CARD_PAD = 24;
const CARD_TEXT_WIDTH = 280;
const CARD_GAP = 10;
const TARGET = 28;
const NAME_LINE = 18;
const NAME_LINES = 3;
const FOCUS_MS = 50;
const FOCUS_TRIES = 20;

const CONTENT_BY_STATE = {
  new: () => MESSAGES.fresh,
  empty: (model) => ({
    ...MESSAGES.unplanned,
    recent: model.recent?.length > 0 ? model.recent : undefined,
  }),
};

export function stateContent(model) {
  const content = CONTENT_BY_STATE[model.state];
  if (content) return content(model);
  return model.missing ? { title: MESSAGES.missing } : MESSAGES.none;
}

export function beginDraw(focus, page) {
  if (!focus) return;
  focus.drawn = new Set();
  focus.page = page;
}

function claimFocus(focus, left) {
  focus.cx.timer.after(FOCUS_MS, () => {
    const { pending } = focus;
    if (!pending) return;
    const sameChat = pending.page === focus.page;
    const caughtUp = focus.drawn.has(pending.target);
    if (sameChat && !caughtUp && left > 1) return claimFocus(focus, left - 1);
    focus.pending = null;
    if (sameChat && caughtUp) focus[pending.target].focus();
  });
}

function askFocus(focus, target) {
  if (!focus) return;
  focus.pending = { target, page: focus.page };
  claimFocus(focus, FOCUS_TRIES);
}

const nameText = (element) =>
  element
    .min_w_0()
    .line_height(`${NAME_LINE}px`)
    .max_h(NAME_LINE * NAME_LINES)
    .overflow_hidden();

function actionButton({ t, focus }, { id, name, press, target = null }) {
  const button = Button.new(id)
    .accessibility_label(name)
    .tab_stop(true)
    .flex()
    .items_center()
    .min_h(TARGET)
    .px(SIZES.space[1])
    .py(SIZES.space[0])
    .rounded(SIZES.radius.control)
    .bg(t.raise2)
    .border(2)
    .border_color(t.raise2)
    .focus((s) => s.border_color(t.blue))
    .hover((s) => s.bg(t.hover))
    .cursor_pointer()
    .on_click((_event, cx) => press(cx));
  if (!focus || target === null) return button;
  focus.drawn.add(target);
  return button.track_focus(focus[target]);
}

function recentRow(ctx, topic, handlers, target) {
  const { fonts, t } = ctx;
  return actionButton(ctx, {
    id: `progress-recent-${topic}`,
    name: MESSAGES.show(topic),
    target,
    press: (cx) => {
      askFocus(ctx.focus, "undo");
      handlers?.topic?.(topic, cx);
    },
  })
    .w_full()
    .tooltip(topic)
    .child(nameText(textOf(fonts, "body", 12.5, t.t1, topic).w_full()));
}

function recentList(ctx, topics, handlers) {
  const { fonts, t } = ctx;
  return v_flex()
    .id("progress-recent")
    .w_full()
    .max_w(CARD_TEXT_WIDTH)
    .gap(SIZES.space[0])
    .child(
      heading(
        textOf(fonts, "body", 12, t.t2, MESSAGES.recent),
        "progress-pick-heading",
        MESSAGES.recent
      ).text_center()
    )
    .children(
      topics.map((topic, at) => recentRow(ctx, topic, handlers, at === 0 ? "first" : null))
    );
}

export function stateCard(ctx, { title, text = null, art = null, recent = null }, handlers = null) {
  const { fonts, t } = ctx;
  return v_flex()
    .id("progress-state")
    .flex_1()
    .items_center()
    .justify_center()
    .gap(CARD_GAP)
    .p(CARD_PAD)
    .when(art !== null, (el) => el.child(image(art.path).w(art.size[0]).h(art.size[1])))
    .child(
      heading(
        textOf(fonts, "pixel", TYPE.pixel.label, t.t1, title),
        "progress-title",
        title
      ).text_center()
    )
    .when(text !== null, (el) =>
      el.child(
        textOf(fonts, "body", TYPE.body.name, t.t2, text).max_w(CARD_TEXT_WIDTH).text_center()
      )
    )
    .when(recent !== null, (el) => el.child(recentList(ctx, recent, handlers)));
}

export function silentNotice({ fonts, t }, model) {
  const fix = SILENT_FIXES[model.silent];
  if (fix === undefined) return null;
  return v_flex()
    .id("progress-silent")
    .role("status")
    .accessibility_label(`${MESSAGES.silent}. ${fix}`)
    .flex_none()
    .w_full()
    .p(SIZES.space[1])
    .gap(SIZES.space[0])
    .rounded(SIZES.radius.control)
    .bg(t.raise2)
    .child(textOf(fonts, "pixel", TYPE.pixel.card, t.t1, MESSAGES.silent))
    .child(textOf(fonts, "body", 12, t.t2, fix));
}

export function unsavedNotice(ctx, model) {
  if (model.unsaved !== true) return null;
  return v_flex()
    .id("progress-unsaved")
    .role("status")
    .accessibility_label(MESSAGES.unsaved)
    .flex_none()
    .w_full()
    .child(hint(ctx, MESSAGES.unsaved));
}

export function pickedMark(ctx, model, handlers) {
  if (model.picked !== true) return null;
  const { fonts, t } = ctx;
  return h_flex()
    .id("progress-picked")
    .tooltip(model.topic)
    .flex_none()
    .w_full()
    .items_center()
    .gap(SIZES.space[1])
    .child(nameText(textOf(fonts, "body", 12, t.t2, MESSAGES.picked(model.topic)).flex_1()))
    .child(
      actionButton(ctx, {
        id: "progress-unpick",
        name: MESSAGES.undoPick(model.topic),
        target: "undo",
        press: (cx) => {
          askFocus(ctx.focus, "first");
          handlers?.topic?.(null, cx);
        },
      })
        .flex_none()
        .child(textOf(fonts, "body", 12, t.t1, MESSAGES.undo))
    );
}
