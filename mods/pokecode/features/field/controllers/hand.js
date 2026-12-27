/** @import { AsyncContext, Context } from "gpui-kit" */
import { HandView } from "../components/hand-layer.js";

const unchanged = (left, right) =>
  left === right ||
  (left !== null &&
    right !== null &&
    left.x === right.x &&
    left.y === right.y &&
    left.pose === right.pose);

/** @param {(ms: number, run: (cx: AsyncContext) => void) => unknown} after */
export function createHand(after) {
  const slot = { hand: null };
  let entity = null;
  let mounted = false;
  let queued = false;

  function put(hand) {
    if (unchanged(slot.hand, hand)) return false;
    slot.hand = hand;
    return true;
  }

  function flush(cx) {
    queued = false;
    cx.notify(entity);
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
      if ((changed || entering) && !queued) {
        queued = true;
        after(0, flush);
      }
      return entity;
    },
    move(cx, hand) {
      if (hand === null) return false;
      if (put(hand)) cx.notify(entity);
      return mounted;
    },
  };
}
