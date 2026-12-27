/** @import PokeCodeView from "../view.js" */
import { toScreen } from "../../../features/field/utils/camera.js";
import { animated } from "../../../features/field/controllers/herd.js";
import { fxLive } from "../../../features/field/components/scene/utils/water.js";
import { chosenTrainer } from "../../../features/field/utils/trainer-menu.js";
import { snapOffset } from "../../../features/field/utils/pixel-box.js";
import { begin, frameOf } from "../../../features/field/utils/sync.js";
import { phase } from "../../../features/transition/transition.js";
import { CLASSIC_METRICS, POWER_METRICS } from "../../../shared/ui/frames/utils/tag-fit.js";
import { reduced } from "../utils/reduced.js";
import { grid } from "../utils/viewport.js";
import { settle } from "./camera.js";
import { handState } from "./grab.js";
import { settled } from "./resync.js";
import { campScene } from "./world-choice.js";

/** @param {PokeCodeView} view */
function mapParts(view) {
  return {
    fieldFile: view.files[view.world.map] ?? null,
    overFile: view.overs[view.world.map] ?? null,
    water: view.waters[view.world.map] ?? [],
  };
}

/** @param {PokeCodeView} view */
function trainerPick(view) {
  return chosenTrainer(
    view.stores.trainer.choices,
    view.world.tab,
    view.manifest?.trainer?.roster,
    view.manifest?.trainer?.aliases
  );
}

function viewRect(port, camera, dockSpan) {
  if (!port) return null;
  return {
    x: camera.x,
    y: camera.y,
    w: (port.view.width + dockSpan) / camera.zoom,
    h: port.view.height / camera.zoom,
  };
}

/** @param {PokeCodeView} view */
function fxInputs(view) {
  return {
    shown: view.clock.shown(),
    covered: view.pc?.mapCovered() ?? false,
    focused: view.windowActive,
    reduced: reduced(view),
  };
}

/** @param {PokeCodeView} view */
export function sceneOf(view, t, port) {
  const frame = view.size;
  const now = view.clock.now();
  if (view.glide !== null) view.sync = begin(now);
  const kind = frameOf(view.sync);
  const camera = port ? settle(view, port, kind.snap, now) : view.camera;
  const offset = port ? snapOffset(toScreen(camera, port.view, { x: 0, y: 0 })) : { x: 0, y: 0 };
  const move = view.move;
  const covering = phase(view.wipe, now);
  settled(view, now);
  view.move = null;
  const fonts = view.pc?.sceneFonts() ?? null;
  const dockSpan = view.pc?.dockSpan() ?? 0;
  return {
    t,
    size: frame,
    herd: view.herd,
    kinds: view.cast,
    manifest: view.manifest,
    maps: grid(view),
    shelter: view.world.shelter,
    ...mapParts(view),
    covering,
    icons: view.icons,
    iconSizes: view.iconSizes,
    scope: view.world.tab,
    tags: view.config.look.tags,
    details: view.details,
    bubbles: view.bubbles,
    says: view.says,
    trainerPick: trainerPick(view),
    animated: animated(view.herd),
    windowActive: view.windowActive,
    fx: fxLive(fxInputs(view)),
    camp: campScene(view),
    camera,
    zoom: camera.zoom,
    offset,
    levels: view.levels,
    hold: view.hold,
    viewRect: viewRect(port, camera, dockSpan),
    fonts,
    frames: view.pc?.sceneFrames() ?? null,
    metrics: fonts === null ? CLASSIC_METRICS : POWER_METRICS,
    now,
    snap: kind.snap,
    bare: kind.bare,
    resume: kind.resume,
    reduced: reduced(view),
    move,
    area: view.pc?.view(frame) ?? null,
    dockSpan,
    drawer: view.pc?.drawerPolicy() ?? null,
    hand: handState(view, now),
    on: view.on,
    walkers: view.walkers,
    tagViews: view.tagViews,
    seen: new Set(),
    pictures: new Map(),
    marks: [],
  };
}
