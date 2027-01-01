import { div } from "gpui-kit";
import { v_flex } from "gpui-base";

const SCROLL_CHILD = Object.freeze({ pageup: 0, pagedown: 2 });

export function scrollKey(state, stroke, cx) {
  const reads = state.ask.held && state.ask.kind !== "question";
  if (!state.scroll || !reads || !Object.hasOwn(SCROLL_CHILD, stroke)) return false;
  state.scroll.scroll_to_item(SCROLL_CHILD[stroke]);
  cx.stop_propagation();
  cx.notify();
  return true;
}

export function scrollBody(state, { rows, gap, report, scroll }) {
  const key = `ask-${state.ask.id}`;
  const page = report?.key ?? state.sheet ?? 0;
  const area = v_flex().id(`${key}-body-${page}`).w_full().min_h_0().overflow_y_scroll();
  if (report === undefined) return area.gap(gap).children(rows);
  const measured = (el, part) =>
    el.on_size_change((size, cx) => report.run({ part, height: size.height, key: report.key }, cx));
  const inner = measured(
    v_flex().id(`${key}-inner-${page}`).w_full().flex_none().gap(gap).children(rows),
    "content"
  );
  return measured(
    area
      .when(Boolean(scroll), (el) => el.track_scroll(scroll))
      .children([div().flex_none(), inner, div().flex_none()]),
    "view"
  );
}
