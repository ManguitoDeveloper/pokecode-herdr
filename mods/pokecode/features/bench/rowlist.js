import { ScrollHandle, VirtualListScrollHandle, v_flex, v_virtual_list } from "gpui-base";

/** @public */
export const PLAIN_LIMIT = 250;

export function isPlain(count) {
  return count <= PLAIN_LIMIT;
}

export function createRowScroll() {
  return { plain: ScrollHandle.new(), virtual: VirtualListScrollHandle.new() };
}

export function revealRow(scroll, index, count) {
  if (isPlain(count)) {
    scroll.plain.scroll_to_item(index);
    return;
  }
  scroll.virtual.scroll_to_item(index);
}

export function releaseRowScroll(scroll) {
  scroll.plain.release();
  scroll.virtual.release();
}

function bound(element, row, on) {
  if (on.press !== undefined)
    element.on_mouse_down("left", (event, cx) => on.press(row, event, cx));
  if (on.secondary !== undefined)
    element.on_mouse_down("right", (event, cx) => on.secondary(row, event, cx));
  if (on.click !== undefined) element.on_click((event, cx) => on.click(row, event, cx));
  return element;
}

function plainList({ id, rows, build, scroll, gap, on }) {
  return v_flex()
    .id(id)
    .size_full()
    .gap(gap)
    .overflow_y_scroll()
    .track_scroll(scroll.plain)
    .children(rows.map((row, index) => bound(build(row, index), row, on)));
}

function virtualList({ id, rows, rowSize, keyOf, build, scroll, on }) {
  const byKey = new Map(rows.map((row) => [keyOf(row), row]));
  const list = v_virtual_list(
    id,
    rows.length,
    rowSize,
    (index) => keyOf(rows[index]),
    (range) =>
      rows.slice(range.start, range.end).map((row, offset) => build(row, range.start + offset))
  )
    .size_full()
    .track_scroll(scroll.virtual);
  if (on.click !== undefined) {
    list.on_item_click((key, cx) => {
      const row = byKey.get(key);
      if (row !== undefined) on.click(row, on.recent?.() ?? { click_count: 1, modifiers: {} }, cx);
    });
  }
  if (on.secondary !== undefined) {
    list.on_item_secondary_click((key, event, cx) => {
      const row = byKey.get(key);
      if (row !== undefined) on.secondary(row, event, cx);
    });
  }
  return list;
}

export function rowList(spec) {
  if (isPlain(spec.rows.length)) return plainList({ gap: 0, ...spec });
  return virtualList(spec);
}
