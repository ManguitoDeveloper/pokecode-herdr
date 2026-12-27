import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { inFont } from "../../../../shared/ui/bands.js";
import { kindOf } from "../../../../shared/theme/frame-kinds.js";
import { kindPreview } from "../../../../shared/ui/style-kit.js";
import { SIZES, TYPE, withAlpha } from "../../../../shared/theme/tokens.js";
import { HEADER, thumbOf, visibleLines } from "./frame-grid.js";
import { frameScene } from "./components/frame-scene.js";

const GRID = SIZES.frameGrid;
const CAPTION_HEIGHT = 14;
const CAPTION_PAD = 2;
const CELL_PAD_TOP = 3;
const CELL_GAP = 3;
const HEADER_GAP = 6;
const BAR_RADIUS = Object.freeze({ glass: GRID.track / 2, solid: GRID.track / 2, game: 1 });

function caption(text, color, paint) {
  return inFont(div(), paint.fonts.pixel)
    .flex_none()
    .w_full()
    .h(CAPTION_HEIGHT)
    .px(CAPTION_PAD)
    .truncate()
    .text_center()
    .text_size(TYPE.pixel.menu)
    .text_color(color)
    .child(text);
}

function cell(entry, at, state, handlers, paint) {
  const selected = at === state.index;
  const ring = withAlpha(paint.t.selectedRing, 0);
  const noteColor = entry.current ? paint.t.blue : paint.t.t3;
  return v_flex()
    .id(`frame-cell-${entry.key}`)
    .flex_none()
    .w(GRID.cellWidth)
    .h(GRID.cellHeight)
    .items_center()
    .pt(CELL_PAD_TOP)
    .gap(CELL_GAP)
    .cursor_pointer()
    .rounded(SIZES.radius.control)
    .border(1)
    .border_color(selected ? paint.t.selectedRing : ring)
    .when(selected, (el) => el.bg(paint.t.selected))
    .hover((el) => el.bg(paint.t.selected).border_color(paint.t.selectedRing))
    .on_hover((hovered, cx) => {
      if (hovered) handlers.hover(at, cx);
      if (!hovered) handlers.leave?.(at, cx);
    })
    .on_click((_event, cx) => handlers.select(entry, cx))
    .child(kindPreview(kindOf(entry.preview.kind), entry.preview.id, paint))
    .child(caption(entry.label, paint.t.t1, paint))
    .when(entry.note !== "", (el) => el.child(caption(entry.note, noteColor, paint)));
}

function header(line, paint) {
  return inFont(h_flex(), paint.fonts.pixel)
    .id(`frame-group-${line.title}`)
    .absolute()
    .left(0)
    .top(line.offset)
    .w_full()
    .h(line.height)
    .px(GRID.padX)
    .gap(HEADER_GAP)
    .items_center()
    .child(
      div()
        .flex_none()
        .whitespace_nowrap()
        .text_size(TYPE.pixel.menu)
        .text_color(paint.t.t3)
        .child(line.title)
    )
    .child(div().flex_1().h(1).bg(paint.t.hairline));
}

function cells(line, state, handlers, paint) {
  const at = Array.from({ length: line.count }, (_, column) => line.first + column);
  return h_flex()
    .absolute()
    .left(0)
    .top(line.offset)
    .h(line.height)
    .children(at.map((index) => cell(state.entries[index], index, state, handlers, paint)));
}

function lineView(line, state, handlers, paint) {
  if (line.kind === HEADER) return header(line, paint);
  return cells(line, state, handlers, paint);
}

function scrollbar(grid, paint) {
  const thumb = thumbOf(grid.layout, grid.scroll, grid.viewHeight);
  const radius = BAR_RADIUS[paint.style] ?? BAR_RADIUS.glass;
  const track = div()
    .id("frame-scrollbar")
    .relative()
    .flex_none()
    .w(GRID.track)
    .h(grid.viewHeight)
    .rounded(radius)
    .bg(paint.t.ring);
  if (thumb === null) return track;
  return track.child(
    div()
      .id("frame-scroll-thumb")
      .absolute()
      .left(0)
      .top(thumb.top)
      .w(GRID.track)
      .h(thumb.height)
      .rounded(radius)
      .bg(paint.t.t3)
  );
}

function sceneBlock(state, paint) {
  const { grid } = state;
  const pick = state.entries[state.index]?.preview;
  const scene = frameScene(
    { look: state.look, pick, width: grid.width - 2 * GRID.padX, height: grid.scene - GRID.padY },
    paint
  );
  return div().flex_none().px(GRID.padX).pt(GRID.padY).child(scene);
}

export function frameGrid(state, handlers, paint) {
  const { grid } = state;
  const lines = visibleLines(grid.layout, grid.scroll, grid.viewHeight).map((line) =>
    lineView(line, state, handlers, paint)
  );
  const viewport = div()
    .id("frame-grid")
    .relative()
    .flex_none()
    .overflow_hidden()
    .w(grid.columns * GRID.cellWidth)
    .h(grid.viewHeight)
    .children(lines);
  const cellsRow = h_flex()
    .py(GRID.padY)
    .px(GRID.padX)
    .gap(GRID.trackGap)
    .child(viewport)
    .child(scrollbar(grid, paint));
  return v_flex()
    .when(grid.scene > 0, (el) => el.child(sceneBlock(state, paint)))
    .child(cellsRow);
}
