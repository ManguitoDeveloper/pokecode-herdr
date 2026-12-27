/** @import PokeCodeView from "../view.js" */
import { OWNER } from "../../components/drag/utils/owner.js";
import {
  crossed,
  handPose,
  handPoses,
  inside,
  landing,
  outside,
  reduce,
  stale,
  stranded,
} from "../../../features/field/utils/hand.js";
import { carriable, carry, drop, lift, petting } from "../../../features/field/controllers/herd.js";
import { MOTION } from "../../../shared/theme/tokens.js";
import { covered, fieldPoint, viewport } from "../utils/viewport.js";
import { panBy } from "./camera.js";
import { handDuration } from "./creatures.js";
import { focusMoved } from "./motion.js";

/** @param {PokeCodeView} view */
function endGrab(view, overField) {
  const grab = view.grab;
  const target = overField && grab.pos ? landing(view.mask, grab.pos) : null;
  return drop(view.herd, grab.ref, target, view.clock.now());
}

/** @param {PokeCodeView} view */
export function release(view, overField) {
  const dropped = view.mode === "carry" && endGrab(view, overField);
  if (dropped) view.dropAt = view.clock.now();
  view.mode = reduce(view.mode, "release");
  view.drag = null;
  view.grab = null;
  return dropped;
}

/** @param {PokeCodeView} view */
function begin(view) {
  release(view, false);
  view.leftAt = null;
  view.touchedAt = view.clock.now();
  view.dragMoved = false;
}

/** @param {PokeCodeView} view */
export function onPress(view, event, cx) {
  const owner = view.pc === null ? OWNER.map : view.pc.pressOwner(event.position);
  if (owner !== OWNER.map) return;
  cx.stop_propagation();
  begin(view);
  view.mode = reduce(view.mode, "press-field");
  view.drag = {
    startX: event.position.x,
    startY: event.position.y,
    x: event.position.x,
    y: event.position.y,
  };
}

/** @param {PokeCodeView} view */
export function press(view, ref, event) {
  if (covered(view, event)) return;
  begin(view);
  if (!carriable(view.herd, ref)) return;
  view.mode = reduce(view.mode, "press-actor");
  view.grab = { ref, x: event.position.x, y: event.position.y, offset: null, pos: null, at: 0 };
}

/** @param {PokeCodeView} view */
export function handState(view, now) {
  const poses = handPoses(view.manifest);
  if (!poses || !view.pointer || !view.inside) return null;
  const carried = view.mode === "carry" && view.grab !== null;
  const name = handPose(
    {
      mode: view.mode,
      grabbedFor: carried ? now - view.grab.at : null,
      droppedFor: view.dropAt === null ? null : now - view.dropAt,
      petting: petting(view.herd, now),
      pointing: view.over.size > 0,
    },
    poses
  );
  if (!poses[name]) return null;
  return { x: view.pointer.x, y: view.pointer.y, pose: poses[name] };
}

/** @param {PokeCodeView} view */
function paintPan(view, cx) {
  view.clock.cancel("pointer");
  view.pointerDue = view.clock.now() + MOTION.syncMs;
  cx.notify();
}

/** @param {PokeCodeView} view */
function redrawPan(view, cx) {
  view.move = "pan";
  if (view.clock.now() >= view.pointerDue) return paintPan(view, cx);
  view.clock.wake(view.pointerDue, (cx) => paintPan(view, cx), "pointer");
}

/** @param {PokeCodeView} view */
function followPointer(view, cx) {
  const drawn = view.hand.move(cx, handState(view, view.clock.now()));
  if (!drawn || !view.wasShown || focusMoved(view)) cx.notify();
}

/** @param {PokeCodeView} view */
function dragGrab(view, grab, event, cx) {
  const point = fieldPoint(view, event.local_position);
  if (!point) return;
  const lifting = grab.offset === null;
  if (lifting) {
    if (!crossed(grab, event.position)) return;
    const origin = lift(view.herd, grab.ref, view.clock.now());
    if (!origin) {
      release(view, false);
      cx.notify();
      return;
    }
    view.mode = reduce(view.mode, "moved-far");
    grab.offset = { x: origin.x - point.x, y: origin.y - point.y };
    grab.at = view.clock.now();
    view.clock.after(handDuration(view, "grab"), (cx) => cx.notify());
    view.dragMoved = true;
    view.camera = { ...view.camera, follow: null };
  }
  grab.pos = { x: point.x + grab.offset.x, y: point.y + grab.offset.y };
  if (carry(view.herd, grab.ref, grab.pos) || lifting) redrawPan(view, cx);
}

/** @param {PokeCodeView} view */
export function onHover(view, hovered, cx) {
  const now = view.clock.now();
  view.inside = hovered;
  if (!hovered) {
    view.pc?.dragCancel();
    view.over.clear();
    if (view.leftAt === null) view.leftAt = now;
    cx.notify();
    return;
  }
  const lost = stranded(view.mode, view.leftAt, now);
  view.leftAt = null;
  if (!lost) return;
  release(view, false);
  cx.notify();
}

/** @param {PokeCodeView} view */
export function abandon(view, cx) {
  if (view.mode === "idle") return;
  release(view, false);
  cx.notify();
}

/** @param {PokeCodeView} view */
export function strandedGrab(view, now) {
  if (!stranded(view.mode, view.leftAt, now)) return false;
  release(view, false);
  return true;
}

/** @param {PokeCodeView} view */
function dragMap(view, event, cx) {
  const now = view.clock.now();
  if (
    stale(view.mode, view.touchedAt, now, view.leftAt !== null) ||
    outside(view.size, event.local_position)
  ) {
    abandon(view, cx);
    return;
  }
  view.touchedAt = now;
  if (view.grab) return dragGrab(view, view.grab, event, cx);
  const drag = view.drag;
  const { x, y } = event.position;
  if (!view.dragMoved && !crossed({ x: drag.startX, y: drag.startY }, event.position)) return;
  view.mode = reduce(view.mode, "moved-far");
  view.dragMoved = true;
  const moved = panBy(view, drag.x - x, drag.y - y);
  drag.x = x;
  drag.y = y;
  if (moved) redrawPan(view, cx);
}

/** @param {PokeCodeView} view */
export function onDrag(view, event, cx) {
  view.pc?.dragMove(event);
  view.pointer = event.local_position;
  view.inside = true;
  if (view.mode !== "idle") dragMap(view, event, cx);
  followPointer(view, cx);
}

/** @param {PokeCodeView} view */
export function onRelease(view, cx) {
  const port = viewport(view);
  const overField = Boolean(port && view.pointer && inside(port.view, view.pointer));
  if (view.mode === "idle") return;
  release(view, overField);
  if (view.dropAt !== null) view.clock.after(handDuration(view, "drop"), (cx) => cx.notify());
  cx.notify();
}

/** @param {PokeCodeView} view */
export function onUp(view, event, cx) {
  view.pc?.dragRelease(event);
  onRelease(view, cx);
}

/** @param {PokeCodeView} view */
export function releaseFollow(view) {
  const id = view.camera.follow;
  if (!id) return false;
  const creature = view.herd.creatures.get(id);
  if (creature && creature.mode !== "camp" && creature.mode !== "fading") return false;
  view.camera = { ...view.camera, follow: null };
  return true;
}
