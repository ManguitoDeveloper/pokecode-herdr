/** @import PokeCodeView from "../view.js" */
import { campRect } from "../../../features/field/field.js";
import {
  HOME_ZOOM,
  clamp,
  glide,
  home as homeCamera,
  levelLabel,
  pan,
  pinchZoom,
  rehome,
  stepLevel,
  toField,
  track,
  wheelZoom,
  zoomAround,
} from "../../../features/field/utils/camera.js";
import { where } from "../../../features/field/controllers/herd.js";
import { MOTION } from "../../../shared/theme/tokens.js";
import { GLIDE_TICK_MS, PAN_FRAME_MS } from "../view.constants.js";
import { reduced } from "../utils/reduced.js";
import { centre, covered, grid, viewport } from "../utils/viewport.js";
import { resync } from "./resync.js";

/** @param {PokeCodeView} view */
function refresh(view, cx, move) {
  view.move = move;
  if (move !== "pan") return cx.notify();
  if (view.frameQueued) return;
  view.frameQueued = true;
  view.clock.after(PAN_FRAME_MS, (cx) => {
    view.frameQueued = false;
    cx.notify();
  });
}

/** @param {PokeCodeView} view */
export function jump(view, cx) {
  resync(view);
  refresh(view, cx, "jump");
}

/** @param {PokeCodeView} view */
function homed(view, port) {
  if (!view.placed) {
    view.placed = true;
    return homeCamera(view.camera, port.view, campRect(grid(view)));
  }
  if (view.resized) return rehome(view.camera, port.view, campRect(grid(view)), view.homed);
  return view.camera;
}

/** @param {PokeCodeView} view */
export function settle(view, port, snap, now) {
  const { field } = port;
  let camera = homed(view, port);
  view.resized = false;
  const followed = camera.follow ? view.herd.creatures.get(camera.follow) : undefined;
  if (followed) camera = track(camera, port.view, snap ? where(followed, now) : followed.pos);
  view.camera = clamp(camera, port.view, field);
  return view.camera;
}

/** @param {PokeCodeView} view */
export function panBy(view, dx, dy) {
  const port = viewport(view);
  if (!port) return false;
  let camera = view.camera;
  const followed = camera.follow ? view.herd.creatures.get(camera.follow) : undefined;
  if (followed) camera = track(camera, port.view, where(followed, view.clock.now()));
  view.camera = clamp(pan(camera, dx, dy), port.view, port.field);
  view.homed = false;
  view.focus = null;
  return true;
}

/** @param {PokeCodeView} view */
function focusOn(view, area, point) {
  const now = view.clock.now();
  const held = view.focus;
  const same =
    held !== null &&
    held.point.x === point.x &&
    held.point.y === point.y &&
    now - held.at < MOTION.focusMs;
  const anchor = same ? held.anchor : toField(view.camera, area, point);
  view.focus = { point, anchor, at: now };
  return anchor;
}

/** @param {PokeCodeView} view */
function zoomTo(view, level, point, cx) {
  const port = viewport(view);
  if (!port || level === view.camera.zoom) return;
  view.camera = zoomAround(view.camera, port.view, level, focusOn(view, port.view, point), point);
  view.homed = false;
  view.pc?.noteZoom(levelLabel(view.goal ?? level));
  jump(view, cx);
}

/** @param {PokeCodeView} view */
function stopGlide(view) {
  view.glide?.cancel();
  view.glide = null;
  view.goal = null;
}

/** @param {PokeCodeView} view */
function glideTo(view, level, point, ms, cx) {
  stopGlide(view);
  if (level === view.camera.zoom) return;
  if (ms === 0 || reduced(view)) {
    zoomTo(view, level, point, cx);
    return;
  }
  const from = view.camera.zoom;
  const started = view.clock.now();
  view.goal = level;
  const task = view.clock.every(GLIDE_TICK_MS, (cx) => {
    const step = glide(from, level, view.clock.now() - started, ms);
    zoomTo(view, step.zoom, point, cx);
    if (!step.done) return;
    task.cancel();
    if (view.glide === task) stopGlide(view);
  });
  view.glide = task;
}

/** @param {PokeCodeView} view */
export function zoomBy(view, direction, cx) {
  const middle = centre(view);
  if (!middle) return;
  glideTo(
    view,
    stepLevel(view.goal ?? view.camera.zoom, direction),
    middle,
    MOTION.zoomWheelMs,
    cx
  );
}

/** @param {PokeCodeView} view */
export function resetZoom(view, cx) {
  const middle = centre(view);
  if (middle) glideTo(view, HOME_ZOOM, middle, MOTION.zoomWheelMs, cx);
}

/** @param {PokeCodeView} view */
export function viewChanged(view, cx) {
  view.resized = true;
  refresh(view, cx, "drawer");
}

/** @param {PokeCodeView} view */
export function goHome(view, cx) {
  const port = viewport(view);
  if (!port) return;
  view.camera = homeCamera(view.camera, port.view, campRect(grid(view)));
  view.homed = true;
  view.focus = null;
  refresh(view, cx, "home");
}

/** @param {PokeCodeView} view */
export function onScroll(view, event, cx) {
  if (covered(view, event)) return;
  const wheel = wheelZoom(event, view.goal ?? view.camera.zoom, view.wheeling);
  if (wheel === null) {
    if (panBy(view, -event.delta.x, -event.delta.y)) refresh(view, cx, "pan");
    return;
  }
  view.wheeling = wheel.state;
  const point = event.local_position ?? centre(view);
  if (wheel.step === 0 || !point) return;
  glideTo(view, wheel.zoom, point, MOTION.zoomWheelMs, cx);
}

/** @param {PokeCodeView} view */
export function onPinch(view, event, cx) {
  if (covered(view, event)) return;
  const out = pinchZoom(view.pinching, event.delta, event.touch_phase, view.camera.zoom);
  view.pinching = out.state;
  const point = event.local_position ?? centre(view);
  if (!point) return;
  if (out.snap === null) {
    stopGlide(view);
    zoomTo(view, out.zoom, point, cx);
    return;
  }
  glideTo(view, out.snap, point, MOTION.zoomSnapMs, cx);
}
