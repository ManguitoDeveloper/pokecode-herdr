/** @import PokeCodeView from "../view.js" */
import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { theme } from "herdr";
import { ownerTrainerIcon } from "../../../features/field/utils/trainer-menu.js";
import { OWNER_ICON } from "../../../features/chat/utils/user-bubble.js";
import {
  backdropOf,
  cameraPolicy,
  card,
  dialog,
  stageOf,
  world,
} from "../../../features/field/components/scene/scene.js";
import { nearestLevel } from "../../../features/field/utils/camera.js";
import { debugLayer } from "../../../features/field/components/debug/debug.js";
import { gaitOf } from "../../../features/field/utils/gait.js";
import { fieldRel, modPath } from "../../../shared/assets/assets.js";
import { paintOf } from "../../../shared/ui/bands.js";
import { MOTION } from "../../../shared/theme/tokens.js";
import { INSTANT } from "../../../shared/ui/glass.js";
import { menuPopup } from "../../../shared/ui/menu-list.js";
import { policy } from "../../../features/transition/transition.js";
import { curtain as drawCurtain } from "../../../features/transition/components/wipe.js";
import { abandon, onDrag, onHover, onPress, onUp, release } from "../controllers/grab.js";
import { onPinch, onScroll } from "../controllers/camera.js";
import {
  dismissCreatureMenu,
  keyCreatureMenu,
  pickCreatureMenu,
} from "../controllers/creatures.js";
import { bump, timed } from "../../../shared/lib/io/stats.js";
import { sceneOf } from "../controllers/scene.js";
import { stageElements } from "../utils/elements.js";
import { viewport } from "../utils/viewport.js";

/** @param {PokeCodeView} view */
export function curtain(view, frame, covering) {
  return drawCurtain(
    view.config.look.transition,
    frame,
    covering,
    view.wipe?.at ?? null,
    policy(covering)
  );
}

function overRel(s) {
  if (!s.overFile) return null;
  return fieldRel(s.overFile);
}

/** @param {PokeCodeView} view */
export function warm(view, s) {
  if (view.levels === null || !s.fieldFile) return;
  const scope = `${view.world.tab}|${s.fieldFile}|${nearestLevel(s.zoom)}`;
  view.levels.check(scope, fieldRel(s.fieldFile));
  const blur = view.pc?.wantsBlur() === true;
  const key = `${s.fieldFile}|${s.overFile ?? ""}|${blur}`;
  if (key === view.warmed) return;
  view.warmed = key;
  view.levels.prewarm(fieldRel(s.fieldFile), overRel(s), { blur });
}

/** @param {PokeCodeView} view */
function ownerIcon(view, pick) {
  const keys = [...view.herd.trainers.keys()];
  const stamp = `${view.world.tab}|${keys[0] ?? ""}|${pick ?? ""}|${view.manifest === null ? 0 : 1}`;
  if (stamp === view.ownerStamp) return view.owner;
  view.ownerStamp = stamp;
  view.owner = ownerTrainerIcon(
    view.manifest,
    view.stores.trainer.choices,
    view.world.tab,
    keys,
    OWNER_ICON
  );
  return view.owner;
}

/** @param {PokeCodeView} view */
function backdropFor(view, s, stage, dockSpan) {
  if (dockSpan === 0 || view.levels === null) return null;
  return backdropOf(s, stage);
}

/** @param {PokeCodeView} view */
export function glassScene(view, s, port) {
  if (!port || view.levels === null) return null;
  const blur =
    view.pc.wantsBlur() && s.fieldFile
      ? view.levels.levelBlur(fieldRel(s.fieldFile), s.zoom, overRel(s))
      : null;
  return {
    blur: blur === null ? null : modPath(blur),
    world: { offset: s.offset, field: port.field },
    zoom: s.zoom,
    policy: cameraPolicy(s) ?? INSTANT,
  };
}

/**
 * @param {PokeCodeView} view
 * @param {ReturnType<typeof theme>} t
 */
function rootOf(view, t) {
  const lift = view.lift ?? 0;
  return v_flex()
    .id("pokecode")
    .when(lift === 0, (el) => el.size_full().relative())
    .when(lift > 0, (el) => el.absolute().top(-lift).left(0).right(0).bottom(0))
    .bg(t.canvas)
    .overflow_hidden()
    .cursor_crosshair()
    .when(view.font !== null, (el) => el.font_family(view.font))
    .when(view.pc !== null, (el) => el.track_focus(view.pc.rootFocus))
    .on_scroll_wheel((event, cx) => onScroll(view, event, cx))
    .on_mouse_down("left", (event, cx) => onPress(view, event, cx))
    .on_pinch((event, cx) => onPinch(view, event, cx))
    .on_mouse_move((event, cx) => onDrag(view, event, cx))
    .on_mouse_up("left", (event, cx) => onUp(view, event, cx))
    .on_mouse_down_out((_event, cx) => abandon(view, cx))
    .on_hover((hovered, cx) => onHover(view, hovered, cx))
    .on_size_change((size, cx) => {
      const changed =
        !view.size || size.width !== view.size.width || size.height !== view.size.height;
      view.size = size;
      view.pc?.onSize(size, cx);
      if (!changed) return;
      view.resized = true;
      if (view.mode !== "idle") release(view, false);
      cx.notify();
    });
}

/** @param {PokeCodeView} view */
export function creatureMenuLayer(view) {
  const paint = paintOf(view.pc?.look ?? {});
  if (view.creatureMenu === null || paint === null) return [];
  return [
    menuPopup({
      id: "creature-menu",
      menu: view.creatureMenu,
      paint,
      look: view.pc.look,
      focus: view.creatureMenuFocus,
      onPick: (item, cx) => pickCreatureMenu(view, item, cx),
      onKey: (event, cx) => keyCreatureMenu(view, event, cx),
      onDismiss: (cx) => dismissCreatureMenu(view, cx),
    }),
  ];
}

/** @param {PokeCodeView} view */
export function build(view, cx) {
  const scene = drawScene(view, cx);
  if ((view.lift ?? 0) === 0) return scene;
  return div().id("pokecode-lift").size_full().relative().overflow_hidden().child(scene);
}

/** @param {PokeCodeView} view */
function gaitFor(view) {
  if (view.motionDebug === null) return undefined;
  return (actor, manifest) => gaitOf(actor, manifest, view.cast);
}

/** @param {PokeCodeView} view */
function drawScene(view, _cx) {
  const t = theme();
  const frame = view.size;
  const root = rootOf(view, t);
  if (!view.mask) return root.children(view.pc?.layers(t) ?? []);
  const port = viewport(view);
  const s = sceneOf(view, t, port);
  view.seen = s.seen;
  warm(view, s);
  view.pc?.noteWorld(glassScene(view, s, port), ownerIcon(view, s.trainerPick));
  const stage = timed("stage", () => stageOf(s));
  bump("elements", stageElements(stage));
  const backdrop = backdropFor(view, s, stage, s.dockSpan);
  if (s.walkers.rim(backdrop === null ? [] : backdrop.actors)) s.marks.push(s.now + MOTION.syncMs);
  view.marks = [...new Set(s.marks)];
  view.pc?.noteBackdrop(backdrop);
  const selected = view.cardId === null ? undefined : view.herd.creatures.get(view.cardId);
  const { covering } = s;
  const held = view.hand.sync(s.hand);
  return root
    .child(world(s, stage, debugLayer(s, stage, view.motionDebug, gaitFor(view))))
    .when(frame !== null && s.tags, (el) => el.children(dialog(s)))
    .when(Boolean(selected) && frame !== null, (el) => el.child(card(s, selected)))
    .when(frame !== null && view.pc !== null, (el) => el.children(view.curtain(frame, covering)))
    .when(view.pc !== null, (el) => el.children(view.pc.layers(t)))
    .children(creatureMenuLayer(view))
    .when(held !== null, (el) => el.child(held))
    .when(frame !== null && view.pc === null, (el) => el.children(view.curtain(frame, covering)));
}
