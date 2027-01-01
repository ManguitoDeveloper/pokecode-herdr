/** @import { AsyncContext, Context } from "gpui-kit" */
import { createBatch } from "../../../shared/lib/clock/one-shot.js";
import { HandView } from "../components/hand-layer.js";

const unchanged = (left, right) =>
  left === right ||
  (left !== null &&
    right !== null &&
    left.x === right.x &&
    left.y === right.y &&
    left.pose === right.pose);

/**
 * @param {(ms: number, run: (cx: AsyncContext) => void) => unknown} after
 * @param {Parameters<typeof createBatch>[1]} [watch]
 */
export function createHand(after, watch) {
  const slot = { hand: null };
  let entity = null;
  let mounted = false;
  const batch = createBatch(after, watch, (cx) => cx.notify(entity));

  function put(hand) {
    if (unchanged(slot.hand, hand)) return false;
    slot.hand = hand;
    return true;
  }

  return {
    mount(cx) {
      entity = cx.new(HandView, { slot });
    },
    sync(hand) {
      const entering = !mounted && hand !== null;
      mounted = hand !== null;
      const changed = put(hand);
      if (hand === null) return null;
      if (changed || entering) batch.add("hand");
      batch.retry();
      return entity;
    },
    move(cx, hand) {
      if (hand === null) return false;
      if (put(hand)) cx.notify(entity);
      return mounted;
    },
    reset() {
      batch.reset();
      slot.hand = null;
      mounted = false;
    },
    retry: batch.retry,
  };
}
