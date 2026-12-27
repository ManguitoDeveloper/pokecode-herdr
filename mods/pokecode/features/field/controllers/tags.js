import { createPool } from "../../../shared/utils/retained-pool.js";
import { TagView } from "../components/tag-layer.js";

/** @param {(ms: number, run: (cx: import("gpui-kit").AsyncContext) => void) => unknown} after */
export function createTags(after) {
  const slots = new Map();
  const dirty = new Set();
  const pool = createPool(TagView, {
    onDrop: (key) => {
      slots.delete(key);
      dirty.delete(key);
    },
  });
  let queued = false;

  function flush(cx) {
    queued = false;
    for (const key of dirty) {
      const entity = pool.entity(key);
      if (entity !== null) cx.notify(entity);
    }
    dirty.clear();
  }

  function slotOf(key) {
    if (!slots.has(key)) slots.set(key, { sig: "", draw: null, drawn: false });
    return slots.get(key);
  }

  return {
    sync(cx, keys) {
      const wanted = new Map();
      for (const key of keys) wanted.set(key, { sig: [""], props: { slot: slotOf(key) } });
      pool.sync(cx, wanted);
    },
    draw(key, sig, body) {
      const entity = pool.entity(key);
      if (entity === null) return null;
      const slot = slotOf(key);
      if (slot.sig === sig) return [entity];
      slot.sig = sig;
      slot.draw = body;
      if (!slot.drawn) {
        slot.drawn = true;
        return [entity];
      }
      dirty.add(key);
      if (!queued) {
        queued = true;
        after(0, flush);
      }
      return [entity];
    },
    size: pool.size,
  };
}
