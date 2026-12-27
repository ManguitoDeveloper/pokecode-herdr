import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { formatBytes } from "../../../bench/viewerkit.js";
import { glyph, headerBand, inFont } from "../../../../shared/ui/bands.js";
import { fadePolicy, shield } from "../../../../shared/ui/glass.js";
import { insetsOf, isGame, stylePanel } from "../../../../shared/ui/style-kit.js";
import { MOTION, SIZES, TYPE, glassFill } from "../../../../shared/theme/tokens.js";
import { SPEECH } from "../../../../shared/theme/window-skin.js";
import { pulsing } from "../../../../shared/ui/pulse.js";
import { coverBox, counterText, gridLayout, stageBox, viewerSize } from "./images.model.js";

const MEDIA_LABELS = Object.freeze({
  unavailable: "Image unavailable",
  more: (count) => `+${count}`,
  workbench: "Open in Workbench",
  finder: "Reveal in Finder",
  close: "Close",
  previous: "Previous image",
  next: "Next image",
  failed: "Cannot show this image",
  dimensions: (size) => `${size.width} × ${size.height}`,
});

const GALLERY = Object.freeze({
  pad: 16,
  arrow: 36,
  footer: 30,
  band: SIZES.band,
  upscale: 3,
});
export const BUBBLE_STYLE = Object.freeze({
  radius: SIZES.radius.skin,
  fill: SPEECH.well,
  ink: SPEECH.ink,
  muted: SPEECH.muted,
  link: SPEECH.ink,
});

const PULSE = { from: MOTION.pulseRange[0], to: MOTION.pulseRange[1], period: MOTION.pulseMs };
const LINK_GAP = 4;
const PILL_HEIGHT = 22;
const ARROW_GLYPH = [8, 12];
const CLOSE_GLYPH = [12, 12];
const HOVER_OPACITY = 0.88;
const KEY_OPEN = new Set(["enter", "space"]);

export function panelStyle(paint) {
  return {
    radius: SIZES.radius.row,
    fill: paint.t.raise2,
    ink: paint.t.t1,
    muted: paint.t.t3,
    link: paint.t.cyan,
  };
}

function voice(paint, name, size, color) {
  return inFont(div(), paint.fonts[name]).text_size(size).text_color(color);
}

function slot(box, id) {
  return div()
    .id(id)
    .absolute()
    .left(box.left)
    .top(box.top)
    .w(box.width)
    .h(box.height)
    .overflow_hidden();
}

export function coverImage(tile, box) {
  const fit = coverBox(box, tile.source);
  return image(tile.thumb.url).absolute().left(fit.left).top(fit.top).w(fit.width).h(fit.height);
}

function veil(box, paint, children) {
  return h_flex()
    .absolute()
    .left(0)
    .top(0)
    .w(box.width)
    .h(box.height)
    .items_center()
    .justify_center()
    .bg(paint.t.keyline)
    .children(children);
}

function moreMark(box, count, paint) {
  return veil(box, paint, [
    inFont(div(), paint.fonts.pixel)
      .text_size(TYPE.pixel.card)
      .text_color(paint.t.t1)
      .child(MEDIA_LABELS.more(count)),
  ]);
}

function unavailableBody(tile, box, spec) {
  const { paint, style } = spec;
  return v_flex()
    .absolute()
    .left(0)
    .top(0)
    .w(box.width)
    .h(box.height)
    .items_center()
    .justify_center()
    .gap(2)
    .px(6)
    .child(
      voice(paint, "body", TYPE.body.meta, style.ink).text_center().child(MEDIA_LABELS.unavailable)
    )
    .child(
      voice(paint, "mono", TYPE.mono.chip, style.muted)
        .w_full()
        .text_center()
        .truncate()
        .whitespace_nowrap()
        .child(tile.name)
    );
}

export function openable(el, tile, spec) {
  const focus = spec.focus;
  return el
    .cursor_pointer()
    .hover((state) => state.opacity(HOVER_OPACITY))
    .focus((state) => state.opacity(HOVER_OPACITY))
    .when(focus?.id === tile.id, (node) => node.track_focus(focus.handle))
    .on_click((_event, cx) => {
      cx.stop_propagation();
      spec.open(tile.id, cx);
    })
    .on_key_down((event, cx) => {
      if (!KEY_OPEN.has(event.keystroke ?? event.key)) return;
      cx.stop_propagation();
      spec.open(tile.id, cx);
    });
}

function tileView(tile, box, spec) {
  const { paint, style } = spec;
  const el = slot(box, `media-${tile.id}`).rounded(style.radius).bg(style.fill);
  if (tile.status === "pending") return pulsing(el, PULSE, { reduced: paint.reduceMotion });
  if (tile.status === "unavailable") return el.child(unavailableBody(tile, box, spec));
  return openable(el, tile, spec)
    .child(coverImage(tile, box))
    .when(box.more > 0, (node) => node.child(moreMark(box, box.more, paint)));
}

function linkRow(link, spec) {
  return voice(spec.paint, "body", TYPE.body.meta, spec.style.link)
    .id(`media-link-${link.url}`)
    .w_full()
    .truncate()
    .whitespace_nowrap()
    .cursor_pointer()
    .tooltip(link.url)
    .on_click((_event, cx) => {
      cx.stop_propagation();
      cx.open_url(link.url);
    })
    .child(link.label);
}

export function linkRows(links, spec) {
  if (links.length === 0) return null;
  return v_flex()
    .flex_none()
    .w_full()
    .gap(LINK_GAP)
    .children(links.map((link) => linkRow(link, spec)));
}

export function mediaGrid(spec) {
  const found = spec.media?.tilesOf(spec.item) ?? null;
  if (found === null) return null;
  const { tiles, links } = found;
  const layout = gridLayout(tiles.length, spec.width, { source: tiles[0]?.source ?? null });
  const open = (id, cx) => spec.open(tiles, id, cx);
  const view = { ...spec, open };
  return v_flex()
    .flex_none()
    .w_full()
    .gap(LINK_GAP)
    .when(tiles.length > 0, (el) =>
      el.child(
        div()
          .relative()
          .flex_none()
          .w(layout.width)
          .h(layout.height)
          .children(layout.tiles.map((box) => tileView(tiles[box.index], box, view)))
      )
    )
    .children(links.map((link) => linkRow(link, spec)));
}

function pill(paint, id, label, onClick) {
  return voice(paint, "body", TYPE.body.meta, paint.t.t1)
    .id(id)
    .flex_none()
    .h(PILL_HEIGHT)
    .px(8)
    .flex()
    .items_center()
    .rounded(SIZES.radius.control)
    .bg(paint.t.raise2)
    .cursor_pointer()
    .hover((state) => state.bg(paint.t.hover))
    .on_click((_event, cx) => {
      cx.stop_propagation();
      onClick(cx);
    })
    .child(label);
}

function roundButton(paint, id, glyphName, size, onClick) {
  return h_flex()
    .id(id)
    .flex_none()
    .w(GALLERY.arrow)
    .h(GALLERY.arrow)
    .items_center()
    .justify_center()
    .rounded(SIZES.radius.pill)
    .bg(paint.t.raise2)
    .cursor_pointer()
    .hover((state) => state.bg(paint.t.hover))
    .on_click((_event, cx) => {
      cx.stop_propagation();
      onClick(cx);
    })
    .child(glyph(glyphName, size, paint.t.t1));
}

function stageImage(current, entry, box, paint) {
  const url = entry.viewer?.state === "ready" ? entry.viewer.url : entry.thumb.url;
  const size = viewerSize(entry.source, box, GALLERY.upscale);
  return div()
    .id(`gallery-image-${current.id}`)
    .flex_none()
    .w(size.width)
    .h(size.height)
    .rounded(SIZES.radius.row)
    .overflow_hidden()
    .bg(paint.t.well)
    .on_click((_event, cx) => cx.stop_propagation())
    .child(image(url).w(size.width).h(size.height));
}

function footerView(entry, paint) {
  return h_flex()
    .w_full()
    .flex_none()
    .h(GALLERY.footer)
    .px(GALLERY.pad)
    .gap(12)
    .items_center()
    .child(
      voice(paint, "mono", TYPE.mono.line, paint.t.t1)
        .flex_1()
        .min_w(0)
        .truncate()
        .whitespace_nowrap()
        .child(entry.name)
    )
    .child(
      voice(paint, "mono", TYPE.mono.chip, paint.t.t3)
        .flex_none()
        .whitespace_nowrap()
        .child(`${MEDIA_LABELS.dimensions(entry.source)} · ${formatBytes(entry.bytes)}`)
    );
}

function galleryShell(paint, rect) {
  const root = v_flex().id("chat-gallery").absolute().left(0).top(0).w(rect.width).h(rect.height);
  if (isGame(paint.style))
    return stylePanel(root, paint, {
      token: "glassChat",
      radius: SIZES.radius.drawer,
      width: rect.width,
      height: rect.height,
    });
  return root
    .rounded(SIZES.radius.drawer)
    .overflow_hidden()
    .bg(glassFill(paint.t.glassChat, paint.style));
}

export function galleryOverlay({ state, media, paint, look, rect, focus, handlers }) {
  const current = state.items[state.index];
  const entry = media.infoOf(current.key) ?? current;
  const room = insetsOf(paint.style, paint.frame);
  const round = isGame(paint.style) ? 0 : SIZES.radius.drawer;
  const inside = {
    ...rect,
    width: rect.width - room.left - room.right,
    height: rect.height - room.top - room.bottom,
  };
  const box = stageBox(inside, {
    band: GALLERY.band,
    footer: GALLERY.footer,
    pad: GALLERY.pad,
    arrow: GALLERY.arrow,
  });
  const many = state.items.length > 1;
  const actions = h_flex()
    .flex_none()
    .gap(6)
    .items_center()
    .child(pill(paint, "gallery-workbench", MEDIA_LABELS.workbench, (cx) => handlers.workbench(cx)))
    .child(pill(paint, "gallery-finder", MEDIA_LABELS.finder, (cx) => handlers.finder(cx)))
    .child(roundButton(paint, "gallery-close", "cross", CLOSE_GLYPH, (cx) => handlers.close(cx)));
  const arrow = (id, name, onClick) =>
    many
      ? roundButton(paint, id, name, ARROW_GLYPH, onClick)
      : div().flex_none().w(GALLERY.arrow).h(GALLERY.arrow);
  const stage = h_flex()
    .id("gallery-stage")
    .flex_1()
    .min_h(0)
    .w_full()
    .px(GALLERY.pad)
    .items_center()
    .justify_center()
    .on_click((_event, cx) => handlers.close(cx))
    .child(arrow("gallery-prev", "cursor-left", (cx) => handlers.step(-1, cx)))
    .child(
      h_flex()
        .flex_1()
        .h_full()
        .items_center()
        .justify_center()
        .child(stageImage(current, entry, box, paint))
    )
    .child(arrow("gallery-next", "cursor-right", (cx) => handlers.step(1, cx)));
  return galleryShell(paint, rect)
    .opacity(state.shown ? 1 : 0)
    .transition("opacity", fadePolicy(paint.reduceMotion, "chat"))
    .track_focus(focus)
    .on_mouse_down("left", shield)
    .on_scroll_wheel(shield)
    .on_key_down((event, cx) => handlers.key(event, cx))
    .child(headerBand({ title: counterText(state), right: actions, look, round }))
    .child(stage)
    .child(footerView(entry, paint));
}
