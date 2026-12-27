/** @import { PaperMeasureItem } from "../../shared/theme/paper/paper.types.js" */
import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { paperBody, paperText } from "./paperview.js";

const MEASURE_BATCH = 40;

/**
 * @template {{ mk: string }} T
 * @param {T[]} items
 * @param {Map<string, number>} measures
 * @returns {T[]}
 */
export function pendingItems(items, measures) {
  return items.filter((item) => !measures.has(item.mk)).slice(0, MEASURE_BATCH);
}

function measured(item, id) {
  const ctx = {
    g: { fontSize: item.size, pitch: item.pitch },
    record: { ink: item.ink },
    font: item.font,
  };
  if (item.plain) return paperText(ctx).w(item.width).child(item.text);
  return paperBody(`pm-${id}`, item.text, item.width, ctx);
}

/**
 * @param {PaperMeasureItem[]} items
 * @param {{ idOf: (mk: string) => number, onMeasured: (item: PaperMeasureItem, height: number, cx: { notify: () => void }) => void }} handlers
 */
export function measureLayer(items, { idOf, onMeasured }) {
  const views = items.map((item) =>
    div()
      .w(item.width)
      .on_size_change((size, cx) => onMeasured(item, size.height, cx))
      .child(measured(item, idOf(item.mk)))
  );
  return v_flex().absolute().top(0).left(0).opacity(0).children(views);
}
