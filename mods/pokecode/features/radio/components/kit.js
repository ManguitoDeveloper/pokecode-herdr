import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { glyph } from "../../../shared/ui/bands.js";
import { MESSAGES } from "../utils/copy.js";
import { iconFile } from "../../../shared/ui/menu.js";
import { SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { textOf } from "../../../shared/ui/text.js";

export const BOX_GLYPH = Object.freeze({
  empty: "box",
  checked: "box-checked",
  partial: "box-partial",
});
const DISABLED = 0.4;
const VOLUME_STEPS = 10;

export function icon(name, size) {
  return image(iconFile(name)).flex_none().w(size).h(size);
}

export function cover({ t }, thumb, size, radius = SIZES.radius.chip) {
  const tile = div()
    .flex_none()
    .w(size)
    .h(size)
    .rounded(radius)
    .overflow_hidden()
    .bg(t.raise2)
    .flex()
    .items_center()
    .justify_center();
  if (thumb === null || thumb === undefined)
    return tile.child(glyph("note", [Math.round(size / 5), Math.round(size / 4)], t.t3));
  return tile.child(image(thumb).w(size).h(size));
}

export function press(ctx, el, { id, label, disabled = false, hover, activate }) {
  const { handlers, nav, t } = ctx;
  const base = el.id(id).role("button").accessibility_label(label);
  if (disabled) return base.opacity(DISABLED);
  const focused = nav.add(id, activate);
  return base
    .when(focused, (node) => node.border(1).border_color(t.t1))
    .cursor_pointer()
    .hover((s) => s.bg(hover))
    .on_mouse_down("left", (_event, cx) => handlers.cursor?.(id, cx))
    .on_click((_event, cx) => activate(cx));
}

export function stepper(ctx, { id, label, glyphName, size, box, activate }) {
  const { t } = ctx;
  return press(
    ctx,
    h_flex()
      .flex_none()
      .w(box)
      .h(box)
      .items_center()
      .justify_center()
      .rounded(SIZES.radius.control)
      .bg(t.raise2),
    { id, label, hover: t.hover, activate }
  ).child(glyph(glyphName, size, t.t1));
}

export function volumeSegments(ctx, view, { width, height, gap, on, off }) {
  const level = Math.round(view.volume * VOLUME_STEPS);
  const segments = Array.from({ length: VOLUME_STEPS }, (_, index) =>
    div()
      .id(`radio-volume-${index + 1}`)
      .role("button")
      .flex_none()
      .w(width)
      .h(height)
      .rounded(SIZES.radius.hint / 2)
      .bg(index < level ? on : off)
      .cursor_pointer()
      .accessibility_label(MESSAGES.volume(index + 1))
      .on_click((_event, cx) => ctx.handlers.setVolume?.((index + 1) / VOLUME_STEPS, cx))
  );
  return h_flex().items_center().gap(gap).children(segments);
}

export function hint({ fonts, t }, message, color = t.t3) {
  return textOf(fonts, "body", 12, color, message);
}

export function clearLink(ctx, group) {
  const { fonts, handlers, t } = ctx;
  return press(ctx, h_flex().flex_none().px(SIZES.space[0]).h(26).items_center(), {
    id: `radio-${group.id}-clear`,
    label: `${MESSAGES.clear} ${group.label}`,
    hover: t.hover,
    activate: (cx) => handlers.clear?.(group.clear, cx),
  }).child(textOf(fonts, "body", 12, t.blue, MESSAGES.clear));
}

export function refreshLink(ctx, scanning) {
  const { fonts, handlers, t } = ctx;
  const label = scanning ? MESSAGES.refreshing : MESSAGES.refresh;
  return press(ctx, h_flex().flex_none().px(SIZES.space[0]).h(26).items_center(), {
    id: "radio-refresh",
    label,
    disabled: scanning,
    hover: t.hover,
    activate: (cx) => handlers.refresh?.(cx),
  }).child(textOf(fonts, "body", 12, t.blue, label));
}

export function foldHeader(ctx, { id, label, open, count = 0, trailing = null, activate }) {
  const { fonts, t } = ctx;
  const toggle = press(ctx, h_flex().flex_1().items_center().gap(SIZES.space[1]).h(26), {
    id,
    label: MESSAGES.folded(label, open),
    hover: t.hover,
    activate,
  });
  const tail = trailing === null ? null : trailing();
  return h_flex()
    .items_center()
    .gap(SIZES.space[1])
    .child(
      toggle
        .child(glyph(open ? "cursor-down" : "cursor-right", open ? [12, 8] : [8, 12], t.t3))
        .child(textOf(fonts, "pixel", TYPE.pixel.card, t.t3, label.toUpperCase()))
        .when(count > 0, (el) =>
          el.child(textOf(fonts, "pixel", TYPE.pixel.card, t.blue, String(count)))
        )
    )
    .when(tail !== null, (el) => el.child(tail));
}
