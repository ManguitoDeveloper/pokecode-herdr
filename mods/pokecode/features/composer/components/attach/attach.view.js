import { div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { inFont } from "../../../../shared/ui/bands.js";
import { SIZES, TYPE, glassFill } from "../../../../shared/theme/tokens.js";
import { STRIP } from "./attach.model.js";

const CLOSE = "mods/workspace-chrome/x.svg";
const KIND_ICON = {
  image: "mods/workspace-chrome/file-text.svg",
  file: "mods/workspace-chrome/file-text.svg",
  folder: "mods/workspace-chrome/folder.svg",
  link: "mods/workspace-chrome/git-branch.svg",
};
const ICON = 14;
const CLOSE_HIT = 18;
const CLOSE_ICON = 8;
const MORE_ID = "composer-strip-more";

function framed(el, paint, hot, idle) {
  const { t } = paint;
  if (hot) return el.border(1).border_color(t.selectedRing).bg(t.selected);
  return el.border(1).border_color(t.hairline).bg(t[idle]);
}

function closeButton(item, paint, remove) {
  return h_flex()
    .id(`composer-strip-close-${item.id}`)
    .flex_none()
    .w(CLOSE_HIT)
    .h(CLOSE_HIT)
    .items_center()
    .justify_center()
    .rounded(CLOSE_HIT / 2)
    .bg(glassFill(paint.t.glassPill, paint.style))
    .cursor_pointer()
    .on_click((_event, cx) => remove(item, cx))
    .child(svg(CLOSE).w(CLOSE_ICON).h(CLOSE_ICON).text_color(paint.t.t1));
}

function placeholder(item, paint) {
  return svg(KIND_ICON[item.kind]).flex_none().w(ICON).h(ICON).text_color(paint.t.t3);
}

function artOf(item, paint) {
  const preview = item.preview;
  if (preview?.url == null || preview.shown == null) return placeholder(item, paint);
  return image(preview.url).flex_none().w(preview.shown.width).h(preview.shown.height);
}

function thumb(item, paint, hot, handlers) {
  const body = h_flex().size_full().items_center().justify_center().child(artOf(item, paint));
  return framed(
    div()
      .id(`composer-strip-${item.id}`)
      .relative()
      .flex_none()
      .w(STRIP.thumb)
      .h(STRIP.thumb)
      .rounded(SIZES.radius.row)
      .overflow_hidden(),
    paint,
    hot,
    "raise2"
  )
    .tooltip(handlers.tip(item))
    .on_hover((hovered, cx) => handlers.hover(item.id, hovered, cx))
    .child(body)
    .child(
      div()
        .absolute()
        .top(2)
        .right(2)
        .child(closeButton(item, paint, handlers.remove))
    );
}

function chip(item, paint, hot, handlers) {
  const label = inFont(div(), paint.fonts.body)
    .flex_1()
    .min_w(0)
    .truncate()
    .whitespace_nowrap()
    .text_size(TYPE.body.meta)
    .text_color(hot ? paint.t.blue : paint.t.t1)
    .child(item.name);
  return framed(
    h_flex()
      .id(`composer-strip-${item.id}`)
      .flex_none()
      .w(STRIP.chip)
      .h(STRIP.chipHeight)
      .px(8)
      .gap(6)
      .items_center()
      .rounded(SIZES.radius.row),
    paint,
    hot,
    "raise"
  )
    .tooltip(handlers.tip(item))
    .on_hover((hovered, cx) => handlers.hover(item.id, hovered, cx))
    .child(placeholder(item, paint))
    .child(label)
    .child(closeButton(item, paint, handlers.remove));
}

function itemView(item, paint, hot, handlers) {
  if (item.kind === "image") return thumb(item, paint, hot, handlers);
  return chip(item, paint, hot, handlers);
}

function more(count, paint) {
  return inFont(h_flex(), paint.fonts.mono)
    .id(MORE_ID)
    .flex_none()
    .w(STRIP.more)
    .h(STRIP.chipHeight)
    .items_center()
    .justify_center()
    .rounded(SIZES.radius.row)
    .bg(paint.t.raise)
    .text_size(TYPE.mono.chip)
    .text_color(paint.t.t2)
    .child(`+${count}`);
}

export function attachStrip({ shown, hidden, hover, paint, handlers }) {
  return h_flex()
    .id("composer-strip")
    .gap(STRIP.gap)
    .px(12)
    .pb(8)
    .items_center()
    .overflow_hidden()
    .children(shown.map((item) => itemView(item, paint, hover === item.id, handlers)))
    .when(hidden > 0, (el) => el.child(more(hidden, paint)));
}

export function tagView(paint, hover, token, tip) {
  const hot = hover === token.token.id || token.selected;
  const { t } = paint;
  const frame = framed(
    inFont(h_flex(), paint.fonts.body)
      .id(`composer-token-${token.token.id}`)
      .tooltip(tip(token.token.id))
      .h(token.line_height)
      .max_w(token.available_width)
      .px(4)
      .items_center()
      .rounded(SIZES.radius.chip),
    paint,
    hot,
    "raise2"
  );
  return frame
    .text_size(TYPE.body.composer)
    .text_color(hot ? t.blue : t.t1)
    .child(
      div()
        .min_w(0)
        .truncate()
        .whitespace_nowrap()
        .child(token.token.label ?? token.token.text)
    );
}
