import { div } from "gpui-kit";
import { fadePolicy, glassSurface as drawerSurface } from "../../shared/ui/glass.js";
import { SIZES } from "../../shared/theme/tokens.js";

/** @public */
export const DOCK_ID = "pokecode-bench";
export const DOCK_RADIUS = SIZES.radius.drawer;
const PARKED_GAP = 40;

export function glassSurface(tokens, fill) {
  return div().bg(tokens[fill]);
}

export function dockSurface({
  rect,
  open,
  paint,
  blur = null,
  world = null,
  zoom = 1,
  inner,
  content,
}) {
  const place = open ? rect : { ...rect, left: -(rect.width + PARKED_GAP) };
  return drawerSurface({
    id: DOCK_ID,
    rect: place,
    token: "glassChat",
    t: paint.t,
    style: paint.style,
    frame: paint.frame,
    blur,
    world,
    zoom,
    radius: DOCK_RADIUS,
    inner,
    shielded: false,
    content,
  })
    .opacity(open ? 1 : 0)
    .transition("opacity", fadePolicy(paint.reduceMotion, "chat"));
}
