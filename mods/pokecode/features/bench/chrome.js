import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { fonts as installedFonts } from "herdr";
import { fileIconPath, glyphIn } from "../../shared/assets/assets.js";
import { WINDOWSKIN } from "../../shared/theme/frame-kinds.js";
import { framedBox, isGame } from "../../shared/ui/style-kit.js";
import { MOTION } from "../../shared/theme/tokens.js";
import { drift } from "../../shared/ui/pulse.js";
import { TREE } from "./fsutil.js";
import { pickFonts } from "./theme.js";

export const HEADER_HEIGHT = 34;
const FOOTER_HEIGHT = 30;
export const TAB_BAR_HEIGHT = 34;
export const RAIL_HEIGHT = 36;
const VIEW_RAIL_WIDTH = 44;
export const DIVIDER_WIDTH = 6;
const CONTROL_WIDTH = 32;
/** @public */
export const LABEL_CONTROL_WIDTH = 40;
const CONTROL_HEIGHT = 26;
const POPOVER_WIDTH = 196;
const POPOVER_ROW = 26;
const MENU_PAD = 4;

const CURSOR_DRIFT = { from: 0, to: 3, period: MOTION.cursorMs };

export function shownViewWidth(collapsed, viewWidth) {
  if (collapsed) return VIEW_RAIL_WIDTH;
  return viewWidth;
}

export function editorOffset(collapsed, viewWidth) {
  if (collapsed) return VIEW_RAIL_WIDTH;
  return viewWidth + DIVIDER_WIDTH;
}

export function iconUrl(id) {
  return fileIconPath(`${id}.svg`);
}

export function glyphUrl(glyphDir, name) {
  return glyphIn(glyphDir, name);
}

function resolveFonts(fonts) {
  return fonts ?? pickFonts(installedFonts());
}

export function typed(element, family, size, color) {
  return element
    .text_size(size)
    .text_color(color)
    .when(family !== null, (el) => el.font_family(family));
}

export function pressed(handler) {
  return (event, cx) => {
    cx.stop_propagation();
    handler(event, cx);
  };
}

function interactive(element, handler) {
  return element.cursor_pointer().on_mouse_down("left", pressed(handler));
}

function keyChip(tokens, fonts, keys) {
  return typed(div(), fonts.mono, 10.5, tokens.t2)
    .h(16)
    .px(5)
    .flex_none()
    .rounded(4)
    .bg(tokens.raise2)
    .flex()
    .items_center()
    .child(keys);
}

function hintChip(tokens, fonts, hint) {
  return h_flex()
    .h(16)
    .gap(4)
    .items_center()
    .flex_none()
    .child(keyChip(tokens, fonts, hint.keys))
    .when(hint.label !== undefined, (el) =>
      el.child(typed(div(), fonts.small, 9, tokens.t3).child(hint.label))
    );
}

const KEY_GLYPH_WIDTH = 6.6;
const KEY_CHIP_PADDING = 10;
const LABEL_GLYPH_WIDTH = 7.4;
const KEY_LABEL_GAP = 6;
const HEADER_PADDING = 24;
const HEADER_GAP = 10;
const TITLE_GLYPH_WIDTH = 8;
const CHIP_PADDING = 18;
const CHIP_GLYPH_WIDTH = 7;

export function chipWidth(label) {
  return CHIP_PADDING + [...label].length * CHIP_GLYPH_WIDTH;
}

function hintWidth(hint) {
  const keys = KEY_CHIP_PADDING + [...hint.keys].length * KEY_GLYPH_WIDTH;
  if (hint.label === undefined) return keys;
  return keys + KEY_LABEL_GAP + [...hint.label].length * LABEL_GLYPH_WIDTH;
}

/** @public */
export function fitHeader({ title, hints = [], widths = [], width = null }) {
  if (width === null) return { hints: hints.length, controls: widths.length };
  let room = width - HEADER_PADDING - [...title].length * TITLE_GLYPH_WIDTH;
  let controls = 0;
  for (const slot of widths) {
    if (slot + HEADER_GAP > room) break;
    room -= slot + HEADER_GAP;
    controls += 1;
  }
  let shown = 0;
  for (const hint of hints) {
    const slot = hintWidth(hint);
    if (slot + HEADER_GAP > room) break;
    room -= slot + HEADER_GAP;
    shown += 1;
  }
  return { hints: shown, controls };
}

export function headerBand(
  tokens,
  title,
  hints = [],
  controls = [],
  fonts = null,
  round = 0,
  fit = null
) {
  const family = resolveFonts(fonts);
  const kept = fitHeader({
    title,
    hints,
    widths: fit?.widths ?? controls.map(() => 0),
    width: fit?.width ?? null,
  });
  return h_flex()
    .id("band-header")
    .h(HEADER_HEIGHT)
    .w_full()
    .flex_none()
    .items_center()
    .gap(HEADER_GAP)
    .px(12)
    .overflow_hidden()
    .bg(tokens.band)
    .when(round > 0, (el) => el.rounded_t(round))
    .border_b(1)
    .border_color(tokens.hairline)
    .child(typed(div(), family.pixel, 12, tokens.t1).flex_none().child(title.toUpperCase()))
    .children(hints.slice(0, kept.hints).map((hint) => hintChip(tokens, family, hint)))
    .child(div().flex_1())
    .children(controls.slice(0, kept.controls));
}

const FOOTER_PADDING = 24;
const FOOTER_GAP = 14;

function fitHints(hints, width) {
  const room = width - FOOTER_PADDING;
  let used = 0;
  const kept = [];
  for (const hint of hints) {
    const next = used + hintWidth(hint) + (kept.length > 0 ? FOOTER_GAP : 0);
    if (next > room) break;
    kept.push(hint);
    used = next;
  }
  return kept;
}

export function footerHints(tokens, hints, fonts = null, notice = null, round = 0, width = null) {
  const family = resolveFonts(fonts);
  const bar = h_flex()
    .id("band-footer")
    .h(FOOTER_HEIGHT)
    .w_full()
    .flex_none()
    .items_center()
    .gap(14)
    .px(12)
    .overflow_hidden()
    .bg(tokens.band)
    .when(round > 0, (el) => el.rounded_b(round))
    .border_t(1)
    .border_color(tokens.hairline);
  if (notice !== null)
    return bar.child(typed(div(), family.body, 12, tokens.amber).truncate().child(notice));
  const shown = width === null ? hints : fitHints(hints, width);
  return bar.children(
    shown.map((hint) =>
      h_flex()
        .gap(6)
        .items_center()
        .flex_none()
        .child(keyChip(tokens, family, hint.keys))
        .child(typed(div(), family.pixel, 12, tokens.t3).child(hint.label))
    )
  );
}

export function cursor(tokens, glyphDir, animated = false) {
  return div()
    .relative()
    .w(11)
    .h(12)
    .flex_none()
    .child(
      svg(glyphUrl(glyphDir, "cursor-right"))
        .absolute()
        .left(0)
        .top(0)
        .w(8)
        .h(12)
        .text_color(tokens.blue)
        .when(animated, (el) => drift(el, "left", CURSOR_DRIFT))
    );
}

const DISCLOSURE_GLYPHS = { open: ["cursor-down", 12, 8], closed: ["cursor-right", 8, 12] };
/** @public */
export const DISCLOSURE_SLOT = TREE.arrow;

export function disclosure(tokens, glyphDir, state) {
  const slot = div()
    .w(DISCLOSURE_SLOT)
    .h(DISCLOSURE_SLOT)
    .flex_none()
    .flex()
    .items_center()
    .justify_center();
  const glyph = DISCLOSURE_GLYPHS[state];
  if (glyph === undefined) return slot;
  return slot.child(
    svg(glyphUrl(glyphDir, glyph[0])).flex_none().w(glyph[1]).h(glyph[2]).text_color(tokens.t3)
  );
}

function pocket(tokens, fonts, item, selected) {
  const on = item.id === selected;
  return h_flex()
    .id(`pocket-${item.id}`)
    .h(24)
    .px(8)
    .gap(5)
    .flex_none()
    .items_center()
    .rounded(6)
    .border(1)
    .border_color(tokens.hairline)
    .when(on, (el) => el.bg(tokens.selected).border_color(tokens.selectedRing))
    .when(!on, (el) => el.hover((s) => s.bg(tokens.hover)))
    .when(item.icon !== undefined, (el) => el.child(image(item.icon).w(16).h(16).flex_none()))
    .child(
      typed(div(), item.data === true ? fonts.body : fonts.pixel, 12, tokens.t2)
        .when(on, (el) => el.text_color(tokens.blue))
        .child(item.label)
    )
    .when(item.mark !== undefined, (el) =>
      el.child(typed(div(), fonts.body, 12, tokens.t3).child(item.mark))
    )
    .when(item.count !== undefined, (el) =>
      el.child(typed(div(), fonts.mono, 11, tokens.t3).child(String(item.count)))
    )
    .when(item.onPress !== undefined, (el) =>
      interactive(el, (_event, cx) => item.onPress(item.id, cx))
    );
}

export function pocketChips(tokens, items, selected, fonts = null) {
  const family = resolveFonts(fonts);
  return h_flex()
    .gap(4)
    .items_center()
    .children(items.map((item) => pocket(tokens, family, item, selected)));
}

export function controlButton(tokens, control, fonts = null) {
  const family = resolveFonts(fonts);
  const button = div()
    .id(`control-${control.id}`)
    .w(control.label === undefined ? CONTROL_WIDTH : LABEL_CONTROL_WIDTH)
    .h(CONTROL_HEIGHT)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .rounded(7)
    .border(1)
    .border_color(tokens.hairline)
    .when(control.selected === true, (el) =>
      el.bg(tokens.selected).border_color(tokens.selectedRing)
    )
    .when(control.selected !== true, (el) => el.hover((s) => s.bg(tokens.hover)))
    .when(control.glyph !== undefined, (el) =>
      el.child(svg(control.glyph).w(10).h(10).text_color(tokens.t2))
    )
    .when(control.label !== undefined, (el) =>
      el.child(typed(div(), family.body, 11, tokens.t2).whitespace_nowrap().child(control.label))
    );
  return interactive(button, control.onPress);
}

export function railButton(tokens, fonts, item) {
  const family = resolveFonts(fonts);
  const button = div()
    .id(`rail-${item.id}`)
    .relative()
    .w(32)
    .h(28)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .rounded(8)
    .border(1)
    .border_color(tokens.hairline)
    .when(item.selected, (el) => el.bg(tokens.selected).border_color(tokens.selectedRing))
    .when(!item.selected, (el) => el.hover((s) => s.bg(tokens.hover)))
    .child(image(item.icon).w(18).h(18))
    .when(item.badge > 0, (el) =>
      el.child(
        typed(div(), family.mono, 9.5, tokens.onAccent)
          .absolute()
          .top(-3)
          .right(-3)
          .min_w(14)
          .h(14)
          .px(3)
          .rounded(7)
          .bg(tokens.blue)
          .flex()
          .items_center()
          .justify_center()
          .child(String(item.badge))
      )
    );
  return interactive(button, item.onPress);
}

export function sidebarToggle(tokens, glyphDir, item) {
  const button = div()
    .id("rail-sidebar-toggle")
    .w(32)
    .h(28)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .rounded(8)
    .hover((s) => s.bg(tokens.hover))
    .tooltip(item.collapsed ? "Expand sidebar" : "Collapse sidebar")
    .child(
      svg(glyphUrl(glyphDir, item.collapsed ? "cursor-right" : "cursor-left"))
        .w(8)
        .h(12)
        .text_color(tokens.t2)
    );
  return interactive(button, item.onPress);
}

const PROBLEM_CHIP_CAP = 99;

function hasProblems(counts) {
  return counts !== undefined && counts !== null && counts.error + counts.warning > 0;
}

function problemLabel(counts) {
  const total = counts.error + counts.warning;
  if (total > PROBLEM_CHIP_CAP) return `${PROBLEM_CHIP_CAP}+`;
  return String(total);
}

function problemChip(tokens, fonts, counts) {
  let fill = tokens.amber;
  if (counts.error > 0) fill = tokens.red;
  return typed(div(), fonts.mono, 9.5, tokens.onFill)
    .min_w(14)
    .h(14)
    .px(4)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .rounded(7)
    .bg(fill)
    .child(problemLabel(counts));
}

function tabTrailing(tokens, tab, glyphDir) {
  if (tab.dirty) return div().w(6).h(6).rounded(3).bg(tokens.t1).flex_none();
  const close = div()
    .id(`tab-close-${tab.key}`)
    .w(16)
    .h(16)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .rounded(4)
    .hover((s) => s.bg(tokens.hover));
  return interactive(close, tab.onClose).child(
    svg(glyphUrl(glyphDir, "cross")).w(8).h(8).text_color(tokens.t3)
  );
}

export function tabChip(tokens, fonts, tab, glyphDir) {
  const family = resolveFonts(fonts);
  let nameColor = tokens.t2;
  if (tab.active && !tab.preview) nameColor = tokens.t1;
  if (tab.tone) nameColor = tokens[tab.tone];
  return h_flex()
    .id(`tab-${tab.key}`)
    .relative()
    .h(28)
    .px(8)
    .gap(6)
    .flex_none()
    .items_center()
    .rounded(8)
    .border(1)
    .border_color(tokens.hairline)
    .cursor_pointer()
    .when(tab.active, (el) =>
      el
        .bg(tokens.raise2)
        .border_color(tokens.ring)
        .child(div().absolute().top(0).left(8).right(8).h(1).bg(tokens.highlight))
    )
    .when(!tab.active, (el) => el.hover((s) => s.bg(tokens.hover)))
    .on_mouse_down("left", pressed(tab.onPress))
    .on_mouse_down("right", pressed(tab.onMenu))
    .on_mouse_down("middle", pressed(tab.onClose))
    .child(image(tab.icon).w(14).h(14).flex_none())
    .child(
      typed(div(), family.body, 12.5, nameColor)
        .font_weight(500)
        .whitespace_nowrap()
        .child(tab.name)
    )
    .when(hasProblems(tab.problems), (el) => el.child(problemChip(tokens, family, tab.problems)))
    .child(tabTrailing(tokens, tab, glyphDir));
}

export function ghostChip(tokens, fonts, tab, point) {
  const family = resolveFonts(fonts);
  return h_flex()
    .absolute()
    .left(point.x + 12)
    .top(point.y + 8)
    .h(28)
    .px(8)
    .gap(6)
    .items_center()
    .rounded(8)
    .border(1)
    .border_color(tokens.ring)
    .bg(tokens.glassPill)
    .child(image(tab.icon).w(14).h(14))
    .child(
      typed(div(), family.body, 12.5, tokens.t1)
        .font_weight(500)
        .whitespace_nowrap()
        .child(tab.name)
    );
}

export function dropHighlight(tokens, rect) {
  return div()
    .absolute()
    .left(rect.x)
    .top(rect.y)
    .w(rect.width)
    .h(rect.height)
    .rounded(6)
    .bg(tokens.selected)
    .border(1)
    .border_color(tokens.selectedRing);
}

function menuRow(tokens, family, item, index) {
  const row = h_flex()
    .id(`popover-row-${index}`)
    .h(POPOVER_ROW)
    .px(8)
    .items_center()
    .rounded(6)
    .child(typed(div(), family.body, 12.5, tokens.t1).truncate().child(item.label));
  if (item.disabled) return row.opacity(0.4);
  return interactive(
    row.hover((s) => s.bg(tokens.hover)),
    item.onPress
  );
}

export function menuSurface(el, tokens, paint) {
  if (!isGame(paint?.style))
    return el.p(MENU_PAD).rounded(8).bg(tokens.glassPill).border(1).border_color(tokens.keyline);
  return framedBox(el, {
    id: paint.frame,
    family: WINDOWSKIN,
    color: tokens.glassPill,
    pad: { x: MENU_PAD, y: MENU_PAD },
  });
}

export function popoverMenu(tokens, fonts, items, onDismiss, paint) {
  const family = resolveFonts(fonts);
  return menuSurface(v_flex().id("popover-menu").w(POPOVER_WIDTH), tokens, paint)
    .on_mouse_down_out((_event, cx) => onDismiss(cx))
    .children(items.map((item, index) => menuRow(tokens, family, item, index)));
}

export function emptyText(tokens, fonts, text) {
  const family = resolveFonts(fonts);
  return div()
    .size_full()
    .flex()
    .items_center()
    .justify_center()
    .px(24)
    .child(typed(div(), family.body, 13, tokens.t3).child(text));
}

export function divider(tokens, id, vertical, onPress) {
  const handle = div()
    .id(id)
    .flex_none()
    .relative()
    .when(vertical, (el) => el.w(DIVIDER_WIDTH).h_full().cursor_col_resize())
    .when(!vertical, (el) => el.h(DIVIDER_WIDTH).w_full().cursor_row_resize())
    .on_mouse_down("left", pressed(onPress));
  const line = div()
    .absolute()
    .bg(tokens.hairline)
    .when(vertical, (el) =>
      el
        .left(DIVIDER_WIDTH / 2 - 0.5)
        .top(0)
        .w(1)
        .h_full()
    )
    .when(!vertical, (el) =>
      el
        .top(DIVIDER_WIDTH / 2 - 0.5)
        .left(0)
        .h(1)
        .w_full()
    );
  return handle.child(line);
}

export function textButton(tokens, fonts, button) {
  const family = resolveFonts(fonts);
  const face = typed(div(), family.body, 12.5, tokens.onAccent)
    .id(`button-${button.id}`)
    .h(26)
    .px(12)
    .flex_none()
    .flex()
    .items_center()
    .rounded(7)
    .bg(tokens.blue)
    .font_weight(500)
    .child(button.label);
  return interactive(face, button.onPress);
}

export function goneCard(tokens, fonts, card) {
  const family = resolveFonts(fonts);
  return v_flex()
    .size_full()
    .items_center()
    .justify_center()
    .gap(10)
    .px(24)
    .child(typed(div(), family.pixel, 12, tokens.t1).child(card.title))
    .child(typed(div(), family.mono, 12, tokens.t3).truncate().max_w_full().child(card.path))
    .when(card.action !== undefined, (el) => el.child(textButton(tokens, fonts, card.action)));
}
