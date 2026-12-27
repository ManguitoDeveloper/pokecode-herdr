/** @import PokeCodeView from "../view.js" */
import { campRect, limitMask, overlap } from "../../../features/field/field.js";
import { toField } from "../../../features/field/utils/camera.js";
import { chosenTrainer } from "../../../features/field/utils/trainer-menu.js";
import { portraitRect } from "../../../features/field/components/scene/scene.js";
import { grid, viewport } from "../utils/viewport.js";

/** @param {PokeCodeView} view */
function fieldBox(view, port, rect) {
  const origin = toField(view.camera, port.view, { x: rect.left, y: rect.top });
  const { zoom } = view.camera;
  return { x: origin.x, y: origin.y, w: rect.width / zoom, h: rect.height / zoom };
}

/** @param {PokeCodeView} view */
function portraitCover(view) {
  if (!view.config.look.tags) return [];
  const cover = portraitRect({
    herd: view.herd,
    says: view.says,
    manifest: view.manifest,
    trainerPick: chosenTrainer(
      view.stores.trainer.choices,
      view.world.tab,
      view.manifest?.trainer?.roster,
      view.manifest?.trainer?.aliases
    ),
    size: view.size,
    area: view.pc.view(view.size),
  });
  if (cover === null) return [];
  return [cover];
}

/** @param {PokeCodeView} view */
export function walkMask(view) {
  if (view.pc === null) return view.mask;
  const port = viewport(view);
  const covered = portraitCover(view);
  const region = view.pc.roam(view.size, covered);
  const sight = view.pc.sight(view.size, covered);
  if (!port || !region || !sight) return view.mask;
  const box = fieldBox(view, port, region);
  const keep = overlap(campRect(grid(view)), fieldBox(view, port, sight));
  const key = `${box.x}|${box.y}|${box.w}|${box.h}|${keep.x}|${keep.y}|${keep.w}|${keep.h}`;
  if (view.limited?.mask === view.mask && view.limited.key === key) return view.limited.result;
  view.limited = { mask: view.mask, key, result: limitMask(view.mask, box, keep) };
  return view.limited.result;
}
