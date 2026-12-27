import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { glyph } from "../../../../shared/ui/bands.js";
import { MOTION, SIZES, TYPE, chromeOf, tokens } from "../../../../shared/theme/tokens.js";
import { pulsing, spinning } from "../../../../shared/ui/pulse.js";

const ICON_DIR = "mods/workspace-chrome";
const HEADER_HEIGHT = 28;
const ROW_HEIGHT = 28;
const HEADER_PAD = 10;
const HEADER_GAP = 7;
const CARD_MARGIN = 4;
const CARD_PAD = 10;
const CARD_GAP = 8;
const CHIP_HEIGHT = 16;
const CHIP_PAD = 6;
const BUTTON_HEIGHT = 24;
const BUTTON_PAD = 10;
const ADD_SIZE = 20;
const DOT = 6;
const ICON = 13;
const FOLD_SLOT = 12;
const TEXT_SIZE = 12;
const NOTE_LINE = 17;
const RAIL_CELL = 32;
const BUSY_OPACITY = 0.6;

const CHIP_TEXT = Object.freeze({ login: "NEEDS LOGIN", rebuilt: "REBUILT" });
const NOTE_BY_KIND = Object.freeze({
  login: (group) => `Run this once in a terminal to sign in to ${group.label}:`,
  rebuilt: (group) =>
    `A different herdr-core answers on ${group.label}. Connect forgets the old one and pairs again under the same name.`,
  offline: (group) =>
    group.why ?? `Can't reach ${group.label} right now. It comes back by itself when it wakes.`,
});

function fontsOf(fonts) {
  if (!fonts) return fonts;
  return { ...fonts, small: fonts.small ?? fonts.pixel };
}

function paintOf(group) {
  const look = group.look ?? {};
  const chrome = chromeOf();
  const t = tokens(look.mode ?? chrome?.mode ?? "dark");
  if (!t) return null;
  return { t, fonts: fontsOf(group.fonts), reduceMotion: group.reduceMotion };
}

function text(paint, voice, size, color, content) {
  const family = paint.fonts?.[voice] ?? null;
  return div()
    .text_size(size)
    .text_color(color)
    .when(family !== null, (el) => el.font_family(family))
    .child(content);
}

function icon(name, size, color) {
  return svg(`${ICON_DIR}/${name}.svg`).flex_none().size(size).text_color(color);
}

function foldArrow(group, t) {
  const slot = h_flex().w(FOLD_SLOT).flex_none().justify_center();
  if (group.folded) return slot.child(glyph("cursor-right", [8, 12], t.t3));
  return slot.child(glyph("cursor-down", [12, 8], t.t3));
}

function press(handler, group) {
  return (_event, cx) => {
    cx.stop_propagation();
    handler?.(group, cx);
  };
}

function dot(group, paint) {
  const [low, high] = MOTION.pulseRange;
  return div()
    .flex_none()
    .size(DOT)
    .rounded(DOT / 2)
    .bg(paint.t[group.tone])
    .when(group.pulse, (el) =>
      pulsing(el, { from: low, to: high, period: MOTION.pulseMs }, { reduced: paint.reduceMotion })
    );
}

function glyphOf(group, paint) {
  const name = group.local ? "monitor" : "server";
  return icon(name, ICON, paint.t.t2);
}

function addButton(group, paint, handlers) {
  return div()
    .id(`machine-add-${group.key}`)
    .flex_none()
    .size(ADD_SIZE)
    .flex()
    .items_center()
    .justify_center()
    .rounded(SIZES.radius.chip)
    .cursor_pointer()
    .hover((el) => el.bg(paint.t.raise2))
    .tooltip(`New space on ${group.label}`)
    .on_click(press(handlers?.addSpace, group))
    .child(icon("plus", ICON - 2, paint.t.t2));
}

function lingerMark(group, paint, handlers) {
  return text(paint, "body", TEXT_SIZE, paint.t.amber, "⚠")
    .id(`machine-logout-${group.key}`)
    .flex_none()
    .cursor_pointer()
    .tooltip("Agents stop when you disconnect. Click for the fix.")
    .on_click(press(handlers?.openLinger, group));
}

function expandedHeader(group, paint, handlers) {
  const { t } = paint;
  return h_flex()
    .id(`machine-${group.key}`)
    .w_full()
    .flex_none()
    .h(HEADER_HEIGHT)
    .px(HEADER_PAD)
    .gap(HEADER_GAP)
    .items_center()
    .rounded(SIZES.radius.control)
    .bg(t.band)
    .cursor_pointer()
    .hover((el) => el.bg(t.hover))
    .on_click(press(handlers?.toggle, group))
    .child(foldArrow(group, t))
    .child(glyphOf(group, paint))
    .child(
      text(paint, "pixel", TYPE.pixel.footer, t.t1, group.label.toUpperCase())
        .flex_1()
        .min_w_0()
        .truncate()
    )
    .when(group.lingers, (el) => el.child(lingerMark(group, paint, handlers)))
    .when(group.kind === "offline", (el) =>
      el.child(text(paint, "small", TYPE.small.hint, t.t3, group.stateLabel).flex_none())
    )
    .when(group.canAdd, (el) => el.child(addButton(group, paint, handlers)))
    .child(dot(group, paint));
}

function railBadge(group, paint) {
  return div()
    .absolute()
    .right(-3)
    .bottom(-2)
    .size(DOT)
    .rounded(DOT / 2)
    .border_1()
    .border_color(paint.t.hairline)
    .bg(paint.t[group.tone]);
}

function railHeader(group, paint, handlers) {
  const { t } = paint;
  const action = group.kind === "login" ? handlers?.openSettings : handlers?.toggle;
  return h_flex()
    .w_full()
    .flex_none()
    .mt(CARD_MARGIN)
    .justify_center()
    .child(
      div()
        .id(`machine-${group.key}`)
        .w(RAIL_CELL)
        .h(HEADER_HEIGHT)
        .flex()
        .items_center()
        .justify_center()
        .rounded(SIZES.radius.control)
        .cursor_pointer()
        .hover((el) => el.bg(t.hover))
        .tooltip(group.tooltip)
        .on_click(press(action, group))
        .child(
          div()
            .relative()
            .flex_none()
            .child(glyphOf(group, paint))
            .when(!group.local, (el) => el.child(railBadge(group, paint)))
        )
    );
}

function chip(group, paint) {
  const label = CHIP_TEXT[group.kind] ?? group.stateLabel.toUpperCase();
  return h_flex().child(
    text(paint, "small", TYPE.small.hint, paint.t.onAccent, label)
      .flex_none()
      .h(CHIP_HEIGHT)
      .px(CHIP_PAD)
      .flex()
      .items_center()
      .rounded(SIZES.radius.hint)
      .bg(paint.t[group.tone])
  );
}

function button(group, paint, { id, label, primary, busy = false, onPress }) {
  const { t } = paint;
  const fill = primary ? t.blue : t.raise2;
  const ink = primary ? t.onAccent : t.t1;
  return h_flex()
    .id(`${id}-${group.key}`)
    .flex_none()
    .h(BUTTON_HEIGHT)
    .px(BUTTON_PAD)
    .gap(6)
    .items_center()
    .rounded(SIZES.radius.control)
    .bg(fill)
    .cursor_pointer()
    .when(busy, (el) => el.opacity(BUSY_OPACITY))
    .when(busy, (el) =>
      el.child(
        spinning(icon("spinner", TEXT_SIZE, ink), MOTION.spinMs, { reduced: paint.reduceMotion })
      )
    )
    .child(text(paint, "body", TEXT_SIZE, ink, label).font_medium())
    .when(!busy, (el) => el.on_click(onPress));
}

function loginRow(group, paint, handlers) {
  const { t } = paint;
  const copied = group.login.copied;
  return h_flex()
    .gap(6)
    .items_center()
    .child(
      text(paint, "mono", TEXT_SIZE, t.t1, group.login.command)
        .flex_1()
        .min_w_0()
        .truncate()
        .px(8)
        .py(5)
        .rounded(SIZES.radius.control)
        .bg(t.well)
        .tooltip(group.login.command)
    )
    .child(
      button(group, paint, {
        id: "machine-login-copy",
        label: copied ? "Copied" : "Copy",
        primary: true,
        onPress: press(handlers?.copyLogin, group),
      })
    );
}

function actionRow(group, paint, handlers) {
  if (group.kind === "login") return loginRow(group, paint, handlers);
  if (group.kind === "rebuilt") {
    const busy = group.reconnect.busy;
    const label = busy ? "Connecting…" : "Connect";
    return h_flex().child(
      button(group, paint, {
        id: "machine-connect",
        label,
        primary: true,
        busy,
        onPress: press(handlers?.reconnect, group),
      })
    );
  }
  return h_flex().child(
    button(group, paint, {
      id: "machine-retry",
      label: "Check again",
      primary: false,
      onPress: press(handlers?.refresh, group),
    })
  );
}

function card(group, paint, handlers) {
  const { t } = paint;
  const failure = group.reconnect?.error ?? null;
  return v_flex()
    .id(`machine-card-${group.key}`)
    .w_full()
    .flex_none()
    .mx(CARD_MARGIN)
    .mt(CARD_MARGIN)
    .mb(CARD_MARGIN + 2)
    .p(CARD_PAD)
    .gap(CARD_GAP)
    .rounded(SIZES.radius.row)
    .bg(t.raise)
    .border_1()
    .border_color(t.hairline)
    .child(chip(group, paint))
    .child(
      text(paint, "body", TEXT_SIZE, t.t2, NOTE_BY_KIND[group.kind](group)).line_height(
        `${NOTE_LINE}px`
      )
    )
    .when(failure !== null, (el) =>
      el.child(text(paint, "body", TEXT_SIZE, t.red, failure).line_height(`${NOTE_LINE}px`))
    )
    .child(actionRow(group, paint, handlers));
}

function placeholder(group, paint, handlers) {
  const { t } = paint;
  if (group.body === "loading") {
    const label = group.collapsed ? "…" : "Loading…";
    return h_flex()
      .id(`machine-loading-${group.key}`)
      .w_full()
      .flex_none()
      .h(ROW_HEIGHT)
      .px(HEADER_PAD)
      .items_center()
      .when(group.collapsed, (el) => el.justify_center())
      .child(text(paint, "small", TYPE.small.hint, t.t3, label));
  }
  const row = h_flex()
    .id(`machine-new-${group.key}`)
    .w_full()
    .flex_none()
    .h(ROW_HEIGHT)
    .px(HEADER_PAD)
    .gap(HEADER_GAP)
    .items_center()
    .rounded(SIZES.radius.control)
    .cursor_pointer()
    .hover((el) => el.bg(t.hover))
    .tooltip(`New space on ${group.label}`)
    .on_click(press(handlers?.addSpace, group));
  if (group.collapsed) return row.justify_center().child(icon("plus", ICON, t.t3));
  return row
    .child(icon("plus", ICON - 1, t.t3))
    .child(text(paint, "body", TEXT_SIZE, t.t3, "New space there"));
}

export function renderMachines(model, handlers) {
  const paint = paintOf(model);
  if (paint === null) return div();
  const header = model.collapsed
    ? railHeader(model, paint, handlers)
    : expandedHeader(model, paint, handlers);
  return v_flex()
    .id(`machine-group-${model.key}`)
    .w_full()
    .flex_none()
    .child(header)
    .when(model.card !== null, (el) => el.child(card(model, paint, handlers)))
    .when(model.body === "loading" || model.body === "empty", (el) =>
      el.child(placeholder(model, paint, handlers))
    );
}
