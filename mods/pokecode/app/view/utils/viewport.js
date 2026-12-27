/** @import PokeCodeView from "../view.js" */
import { zone } from "../../../features/field/field.js";
import { toField } from "../../../features/field/utils/camera.js";

/** @param {PokeCodeView} view */
export function grid(view) {
  return view.world.layout ?? view.maps;
}

/** @param {PokeCodeView} view */
export function viewport(view) {
  if (!view.size || !view.maps) return null;
  const area = zone(view.size, view.pc?.view(view.size) ?? null);
  const layout = grid(view);
  return {
    view: { x: area.x, y: area.y, width: area.w, height: area.h },
    field: { width: layout.cols * layout.tile, height: layout.rows * layout.tile },
  };
}

/** @param {PokeCodeView} view */
export function centre(view) {
  const port = viewport(view);
  if (!port) return null;
  const area = port.view;
  return { x: area.x + area.width / 2, y: area.y + area.height / 2 };
}

/** @param {PokeCodeView} view */
export function covered(view, event) {
  return view.pc !== null && view.pc.covers(event.position ?? event.local_position);
}

/** @param {PokeCodeView} view */
export function fieldPoint(view, local) {
  const port = viewport(view);
  if (!port || !local) return null;
  return toField(view.camera, port.view, local);
}
