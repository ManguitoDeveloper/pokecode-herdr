import { createBatch } from "../../../shared/lib/clock/one-shot.js";
import { createPool } from "../../../shared/utils/retained-pool.js";
import { TagView } from "../components/tag-layer.js";

/**
 * @param {(ms: number, run: (cx: import("gpui-kit").AsyncContext) => void) => unknown} after
 * @param {Parameters<typeof createBatch>[1]} [watch]
 */
export function createTags(after, watch) {
  const slots = new Map();
  const pool = createPool(TagView, {
    onDrop: (key) => {
      slots.delete(key);
      batch.delete(key);
    },
  });
  const batch = createBatch(after, watch, (cx, key) => {
    const entity = pool.entity(key);
    if (entity !== null) cx.notify(entity);
  });
  let emptied = false;

  function slotOf(key) {
    if (!slots.has(key)) slots.set(key, { sig: "", draw: null, drawn: false });
    return slots.get(key);
  }

  return {
    sync(cx, keys) {
      if (emptied) pool.sync(cx, new Map());
      emptied = false;
      const wanted = new Map();
      for (const key of keys) wanted.set(key, { sig: [""], props: { slot: slotOf(key) } });
      pool.sync(cx, wanted);
    },
    draw(key, sig, body) {
      const entity = pool.entity(key);
      if (entity === null) return null;
      const slot = slotOf(key);
      batch.retry();
      if (slot.sig === sig) return [entity];
      slot.sig = sig;
      slot.draw = body;
      if (!slot.drawn) {
        slot.drawn = true;
        return [entity];
      }
      batch.add(key);
      return [entity];
    },
    reset() {
      batch.reset();
      emptied = true;
    },
    retry: batch.retry,
    size: pool.size,
  };
}
