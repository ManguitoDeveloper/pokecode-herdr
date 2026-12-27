import { SIZES } from "../../../../shared/theme/tokens.js";

const GRID = SIZES.frameGrid;
const SCENE = SIZES.frameScene;

export const HEADER = "header";
export const CELLS = "cells";

export const FALLBACK_WINDOW = Object.freeze({ width: 1280, height: 800 });

const COLUMN_STEPS = Object.freeze({ left: -1, right: 1 });
const ROW_STEPS = Object.freeze({ up: -1, down: 1 });

function wrap(index, count) {
  return ((index % count) + count) % count;
}

function pushLine(lines, line) {
  const last = lines.at(-1);
  const top = last === undefined ? 0 : last.top + last.height;
  lines.push({ ...line, top });
}

export function gridLayout(entries, columns) {
  const lines = [];
  const places = [];
  entries.forEach((entry, at) => {
    const starts = at === 0 || entries[at - 1].section !== entry.section;
    if (starts && entry.section !== undefined)
      pushLine(lines, { kind: HEADER, title: entry.sectionTitle, height: GRID.header });
    const last = lines.at(-1);
    const joins = !starts && last.count < columns;
    if (joins) last.count += 1;
    if (!joins) pushLine(lines, { kind: CELLS, first: at, count: 1, height: GRID.cellHeight });
    const line = lines.length - 1;
    places.push({ line, column: at - lines[line].first });
  });
  const end = lines.at(-1);
  const rows = lines.flatMap((line, at) => (line.kind === CELLS ? [at] : []));
  return { lines, places, rows, columns, height: end === undefined ? 0 : end.top + end.height };
}

export function moveFocus(layout, index, key) {
  const count = layout.places.length;
  if (count === 0) return index;
  const across = COLUMN_STEPS[key];
  if (across !== undefined) return wrap(index + across, count);
  const down = ROW_STEPS[key];
  if (down === undefined) return index;
  const { line, column } = layout.places[index];
  const target =
    layout.lines[layout.rows[wrap(layout.rows.indexOf(line) + down, layout.rows.length)]];
  return target.first + Math.min(column, target.count - 1);
}

export function gridKey(layout, index, event) {
  if (event.key === "enter") return { index, action: "select" };
  if (event.key === "escape") return { index, action: "close" };
  return { index: moveFocus(layout, index, event.key), action: null };
}

export function clampScroll(layout, scroll, viewHeight) {
  return Math.min(Math.max(scroll, 0), Math.max(0, layout.height - viewHeight));
}

export function followScroll(layout, index, scroll, viewHeight) {
  const place = layout.places[index];
  if (place === undefined) return clampScroll(layout, scroll, viewHeight);
  const line = layout.lines[place.line];
  const lead = layout.lines[place.line - 1];
  const top = lead?.kind === HEADER ? lead.top : line.top;
  const bottom = line.top + line.height;
  let next = scroll;
  if (top < next) next = top;
  if (bottom > next + viewHeight) next = bottom - viewHeight;
  return clampScroll(layout, next, viewHeight);
}

export function visibleLines(layout, scroll, viewHeight) {
  return layout.lines
    .filter((line) => line.top + line.height > scroll && line.top < scroll + viewHeight)
    .map((line) => ({ ...line, offset: line.top - scroll }));
}

export function thumbOf(layout, scroll, viewHeight) {
  if (layout.height <= viewHeight) return null;
  const height = Math.max(GRID.thumbMin, Math.round((viewHeight * viewHeight) / layout.height));
  const top = Math.round(((viewHeight - height) * scroll) / (layout.height - viewHeight));
  return { top, height };
}

export function wheelPixels(event) {
  const lines = event.delta_lines?.y;
  if (lines !== undefined) return -lines * GRID.wheelStep;
  return 0 - (event.delta?.y ?? 0);
}

export function gridColumns(freeWidth, insetWidth) {
  const room = freeWidth - insetWidth - 2 * GRID.padX - GRID.trackGap - GRID.track;
  return Math.min(GRID.columns, Math.max(1, Math.floor(room / GRID.cellWidth)));
}

function sceneHeight(columns, room) {
  const taken = SCENE.height + GRID.padY;
  if (columns < SCENE.minColumns || room - taken < 2 * GRID.cellHeight) return 0;
  return taken;
}

export function gridView(entries, { size, freeWidth, inset, scroll }) {
  const columns = gridColumns(freeWidth, inset.width);
  const layout = gridLayout(entries, columns);
  const width = columns * GRID.cellWidth + 2 * GRID.padX + GRID.trackGap + GRID.track;
  const chrome = inset.height + 2 * GRID.padY + SIZES.band;
  const free = size.height - SIZES.startMenu.top - GRID.bottom - chrome;
  const scene = sceneHeight(columns, free);
  const viewHeight = Math.max(GRID.cellHeight, Math.min(layout.height, free - scene));
  return {
    layout,
    columns,
    width,
    scene,
    viewHeight,
    scroll: clampScroll(layout, scroll, viewHeight),
    box: { width: width + inset.width, height: viewHeight + chrome + scene },
  };
}
