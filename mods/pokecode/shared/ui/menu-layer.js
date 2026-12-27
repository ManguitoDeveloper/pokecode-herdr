/** @import { Element } from "gpui-kit" */
import { div } from "gpui-kit";
import { Popup } from "gpui-base";
import { ownsWheel } from "./glass.js";

const stop = (_event, cx) => cx.stop_propagation();
const ORIGIN = Object.freeze({ x: 0, y: 0 });

function owned(content) {
  return ownsWheel(content.on_mouse_down("left", stop).on_mouse_down("right", stop));
}

function pointTrigger(id, at, origin) {
  return div()
    .id(`${id}-at`)
    .absolute()
    .left(at.x - origin.x)
    .top(at.y - origin.y)
    .w(1)
    .h(1);
}

/**
 * @param {{
 *   id: string,
 *   at?: { x: number, y: number },
 *   origin?: { x: number, y: number },
 *   trigger?: Element,
 *   content: Element,
 * }} spec
 */
export function menuLayer({ id, at, origin = ORIGIN, trigger, content }) {
  if (trigger !== undefined)
    return Popup.new(id, trigger).anchor("bottom_left").content(owned(content));
  return pointTrigger(id, at, origin).child(
    Popup.new(id, div().w(1).h(1)).anchor("top_left").content(owned(content))
  );
}
