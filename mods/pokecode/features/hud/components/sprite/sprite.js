import { div, image } from "gpui-kit";
import { SIZES } from "../../../../shared/theme/tokens.js";

const MOVING = ["left", "top", "width", "height"];

export function spriteLayer(file, box, shown, policy, fade) {
  const layer = image(file)
    .absolute()
    .left(box.left)
    .top(box.top)
    .w(box.width)
    .h(box.height)
    .opacity(shown ? 1 : 0)
    .transition("opacity", fade);
  return MOVING.reduce((acc, property) => acc.transition(property, policy), layer);
}

export function focusRing(t, width, height) {
  const { ring, ringGap } = SIZES.hud;
  const radius = SIZES.radius.row + ringGap;
  const outer = width + 2 * ringGap;
  const tall = height + 2 * ringGap;
  const inner = div()
    .absolute()
    .left(1)
    .top(1)
    .w(outer - 2)
    .h(tall - 2)
    .rounded(radius - 1)
    .border(ring)
    .border_color(t.blue);
  return div()
    .absolute()
    .left(-ringGap)
    .top(-ringGap)
    .w(outer)
    .h(tall)
    .rounded(radius)
    .border(1)
    .border_color(t.halo)
    .child(inner);
}

export function selectedDot(t, zone, shown, policy) {
  const size = SIZES.hud.dot;
  return div()
    .absolute()
    .left(Math.round((zone - size) / 2))
    .top(SIZES.hud.height - SIZES.hud.dotDrop)
    .w(size)
    .h(size)
    .rounded(size / 2)
    .bg(t.blue)
    .border(1)
    .border_color(t.halo)
    .opacity(shown ? 1 : 0)
    .transition("opacity", policy);
}
