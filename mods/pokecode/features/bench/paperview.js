import { div, image } from "gpui-kit";
import { Editor, TextView, h_flex, v_flex } from "gpui-base";
import {
  MARKER_COLUMN,
  QUOTE_STEP,
  baselineShift,
  blockInset,
} from "../../shared/theme/paper/paper.js";
import { pulsing } from "../../shared/ui/pulse.js";
import { typed } from "./chrome.js";
import { strongMarks } from "./paperblocks.js";
import { paperArt } from "./paperart.js";
import { LOADING_PULSE, withAlpha } from "./theme.js";
import { homeRelative, pluralLines } from "./viewerkit.js";

const BAR_ALPHA = 0.6;
const CODE_PAD = 8;
const BULLET = "•";
const BULLET_SIZE = 2;

/**
 * @param {{ g: { pitch: number } }} ctx
 * @param {number} tall
 * @returns {`${number}px`}
 */
const lineHeight = (ctx, tall = 1) => `${ctx.g.pitch * tall}px`;

const shiftOf = (ctx, size, tall = 1) =>
  baselineShift({
    font: ctx.font,
    size,
    lineHeight: ctx.g.pitch * tall,
    zoom: ctx.g.zoom,
  });

/**
 * @param {{ g: { pitch: number, fontSize: number }, record: { ink: string }, font: string }} ctx
 * @param {number} size
 * @param {number} tall
 */
export function paperText(ctx, size = ctx.g.fontSize, tall = 1) {
  return typed(div(), ctx.font, size, ctx.record.ink).line_height(lineHeight(ctx, tall));
}

export function paperBody(id, text, width, ctx) {
  return TextView.markdown(id, text)
    .selectable()
    .text_size(ctx.g.fontSize)
    .line_height(lineHeight(ctx))
    .text_color(ctx.record.ink)
    .font_family(ctx.font)
    .w(width);
}

const marked = (view, marks, color) =>
  marks.reduce((el, [start, end]) => el.highlight_range(start, end, color), view);

function paperMarked(view, text, links, ctx) {
  return marked(marked(view, strongMarks(text), ctx.strong), links, ctx.band);
}

function quoteBars(row, ctx) {
  const { pitch, zoom } = ctx.g;
  return Array.from({ length: row.quote }, (_, at) =>
    div()
      .absolute()
      .top(0)
      .left(Math.round(at * QUOTE_STEP * pitch))
      .w(Math.max(2, zoom))
      .h(row.lines * pitch)
      .bg(withAlpha(ctx.record.ink, BAR_ALPHA))
  );
}

function markerView(row, ctx) {
  const { pitch, zoom } = ctx.g;
  const cell = div()
    .flex_none()
    .w(Math.round(MARKER_COLUMN * pitch))
    .h(pitch);
  if (row.marker !== BULLET) return cell.child(paperText(ctx).child(row.marker));
  const size = BULLET_SIZE * zoom;
  return cell.flex().items_center().child(div().w(size).h(size).ml(zoom).bg(ctx.record.ink));
}

function textView(row, ctx) {
  const body = paperBody(`pp-${row.key}`, row.text, row.width, ctx);
  const view = paperMarked(body, row.text, row.marks, ctx);
  return div()
    .relative()
    .w_full()
    .h(row.lines * ctx.g.pitch)
    .children(quoteBars(row, ctx))
    .child(
      h_flex()
        .items_start()
        .relative()
        .top(shiftOf(ctx, ctx.g.fontSize))
        .pl(blockInset(row, ctx.g.pitch))
        .when(row.marker !== null, (el) => el.child(markerView(row, ctx)))
        .child(view)
    );
}

function tableView(row, ctx) {
  const cells = row.cells.map((cell, at) =>
    div()
      .flex_none()
      .w(cell.outer)
      .px((cell.outer - cell.width) / 2)
      .child(
        paperMarked(
          paperBody(`pp-${row.key}-${at}`, cell.text, cell.width, ctx),
          cell.text,
          [],
          ctx
        )
      )
  );
  return h_flex()
    .items_start()
    .relative()
    .top(shiftOf(ctx, ctx.g.fontSize))
    .pl(row.inset)
    .h(row.lines * ctx.g.pitch)
    .children(cells);
}

function ruleView(_row, ctx) {
  return h_flex()
    .w_full()
    .h(ctx.g.pitch)
    .items_center()
    .child(div().w_full().h(Math.max(2, ctx.g.zoom)).bg(ctx.record.ink));
}

function headingView(row, ctx) {
  return paperText(ctx, row.size, row.tall)
    .relative()
    .top(shiftOf(ctx, row.size, row.tall) - row.pull * ctx.g.pitch)
    .when(row.level > 3, (el) => el.font_semibold())
    .child(row.text);
}

function codeView(row, ctx) {
  const entry = ctx.codes.get(row.line);
  const { pitch } = ctx.g;
  const label = () =>
    typed(div(), ctx.small, ctx.g.fontSize - 2, ctx.codeLabel).line_height(lineHeight(ctx));
  return v_flex()
    .w_full()
    .h((row.pitches - 1) * pitch)
    .overflow_hidden()
    .bg(ctx.card)
    .child(
      h_flex()
        .h(pitch)
        .px(CODE_PAD)
        .items_center()
        .child(label().flex_1().child(entry.label))
        .child(label().child(pluralLines(entry.total)))
    )
    .child(
      Editor.new(entry.state)
        .w_full()
        .h((row.pitches - 2) * pitch)
        .text_color(ctx.codeInk)
    );
}

function moreView(row, ctx) {
  const entry = ctx.codes.get(row.line);
  let label = `Show all ${entry.total} lines`;
  if (entry.expanded) label = "Show fewer lines";
  return paperText(ctx).underline().cursor_pointer().child(label);
}

function pictureView(row, ctx) {
  const bleed = Math.round((row.size.width - ctx.g.textWidth) / 2);
  return div()
    .absolute()
    .top(0)
    .left(-bleed)
    .w(row.size.width)
    .h(row.body * ctx.g.pitch)
    .flex()
    .items_center()
    .justify_center()
    .cursor_pointer()
    .child(image(homeRelative(row.state.path)).w(row.size.width).h(row.size.height));
}

function footView(row, ctx) {
  let label = "Show source";
  if (row.open) label = "Hide source";
  return paperText(ctx).underline().cursor_pointer().child(label);
}

function noteView(row, ctx) {
  const text = paperText(ctx).child(row.text);
  if (!row.pulse || ctx.calm) return text;
  return pulsing(text, LOADING_PULSE);
}

function linkView(row, ctx) {
  const path = typed(div(), ctx.small, ctx.g.fontSize, ctx.record.ink)
    .line_height(lineHeight(ctx))
    .truncate()
    .child(row.display);
  return h_flex()
    .gap(8)
    .cursor_pointer()
    .child(paperText(ctx).text_color(ctx.link).bg(ctx.band).child(`» ${row.label}`))
    .child(path);
}

function imageView(row, ctx) {
  const { state } = row;
  if (state.status === "ready")
    return image(state.url).w(row.size.width).h(row.size.height).cursor_pointer();
  if (state.status === "loading") return paperText(ctx).child("Loading image");
  if (row.remote) return paperText(ctx).child(`Remote image not loaded: ${row.alt || row.src}`);
  return paperText(ctx).child(`Image not available: ${row.alt || row.src}`);
}

const CONTENT_BY_KIND = {
  md: textView,
  tablerow: tableView,
  rule: ruleView,
  heading: headingView,
  code: codeView,
  more: moreView,
  diagram: pictureView,
  diagramfoot: footView,
  diagramnote: noteView,
  doclink: linkView,
  image: imageView,
};

export function paperRowView(row, ctx) {
  const build = CONTENT_BY_KIND[row.kind];
  const column = div()
    .relative()
    .flex_none()
    .w(ctx.g.width)
    .h(row.px)
    .overflow_hidden()
    .children(paperArt(row, ctx))
    .when(build !== undefined, (el) =>
      el.child(
        div()
          .absolute()
          .top(0)
          .left(ctx.g.textLeft)
          .w(ctx.g.textWidth)
          .h(row.px)
          .child(build(row, ctx))
      )
    );
  return v_flex().w_full().items_center().child(column);
}
