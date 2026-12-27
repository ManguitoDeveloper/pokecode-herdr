/** @import { PokeCode } from "../pokecode.js" */
import { div, image } from "gpui-kit";
import {
  previewingIsland,
  openKindPicker,
  moveMenu,
  hoverMenu,
  leaveChoice,
  scrollMenu,
  dismissMenu,
} from "../controllers/menu.js";
import { islandPill } from "../controllers/hud.js";
import { radioShown } from "../controllers/radio.js";
import { shownLook } from "../controllers/look.js";
import { islandHandlers, hudHandlers } from "../controllers/handlers.js";
import { chooseDefaultRow, chooseFrame, leaveFrameView } from "../controllers/menu-choice.js";
import { limitsNow, usageOptions } from "../controllers/usage.js";
import { chatIds } from "../controllers/active.js";
import { frameRects, hudState } from "../utils/props.js";
import { fadePolicy } from "../../../shared/ui/glass.js";
import { SIZES, tokens } from "../../../shared/theme/tokens.js";
import { renderRadioIsland } from "../../../features/radio/components/island/island.js";
import {
  islandRects,
  islandSkin,
  skinRoom,
} from "../../../features/radio/components/island/island.model.js";
import { pillRect } from "../../../features/hud/hud.model.js";
import { panelSize } from "../../../features/field/components/picker.js";
import { panelLeft, benchCovers } from "../pokecode.model.js";
import { PATH_KEY } from "../../../features/sidebar/utils/default-space.js";
import { FRAME_VIEW, kindOfView } from "../../../features/start-menu/utils/frame-picker.js";
import { renderStartMenu, iconBox } from "../../../features/start-menu/start-menu.js";
import { linkLive } from "../../../shared/utils/last-seen.js";
import { renderUsageCard } from "../../../features/usage/components/card.js";
import { placeToast } from "../../../features/hud/controllers/zoom-toast.js";
import {
  renderZoomToast,
  planHud,
  renderHud,
  renderFocusLabel,
} from "../../../features/hud/hud.js";
import { PANEL_GAP } from "../pokecode.constants.js";
import { START_ACTIONS } from "../pokecode.registry.js";
import { paintOf } from "../../../shared/ui/bands.js";
import { menuPopup } from "../../../shared/ui/menu-list.js";
import { dismissPillMenu, keyPillMenu, pickPillMenu } from "../controllers/pill-menu.js";

/** @param {PokeCode} shell */
function radioIsland(shell, rects, plan, t) {
  const wire = shell.radioWire;
  const previewing = previewingIsland(shell);
  const placed = islandPill(plan, previewing);
  const view = wire?.view() ?? null;
  const available = placed !== null && view !== null && view.song !== null && !radioShown(shell);
  shell.island.sync({
    focused: shell.hudFocus.get("radio")?.is_focused() === true,
    available,
    previewing,
  });
  if (!available || !shell.island.shown()) return { layers: [], extras: [] };
  const { style, frame, frames, fonts } = shownLook(shell);
  const pill = pillRect(rects.hud, placed);
  const state = {
    t,
    fonts,
    style,
    frame,
    frames,
    reduceMotion: shell.reduced(),
    pill,
    free: rects.free,
    phase: shell.island.phase(),
    reopened: shell.island.reopened(),
    radio: view,
    status: wire.status(),
    map: wire.map,
  };
  const covered = islandRects(pill, rects.free, skinRoom(islandSkin(shownLook(shell)))).expanded;
  return { layers: [renderRadioIsland(state, islandHandlers(shell))], extras: [covered] };
}

/** @param {PokeCode} shell */
export function radioIslandLayer(shell, rects, plan, t) {
  return radioIsland(shell, rects, plan, t).layers;
}

/** @param {PokeCode} shell */
function panel(shell, t, rects, plan) {
  const picker = shell.game.picker;
  if (!picker.isOpen) return { layers: [], extras: [] };
  const placed = plan.shown.find((entry) => entry.id === picker.tab);
  const top = rects.hud.top + rects.hud.height + PANEL_GAP;
  const zone = { width: rects.free.width, height: rects.free.height - top };
  const size = panelSize(zone);
  const left = placed ? panelLeft(rects.hud, placed, size.width, rects.free) : rects.free.left;
  const layer = div()
    .absolute()
    .left(left)
    .top(top)
    .child(picker.render(t, zone, shownLook(shell)));
  return { layers: [layer], extras: [{ left, top, width: size.width, height: size.height }] };
}

/** @param {PokeCode} shell */
export function startMenu(shell, rects) {
  if (!shell.menu.open) return [];
  const spot = rects.startMenu;
  const { entries, offset, total, grid, field } = shell.menuShown();
  const state = {
    entries,
    offset,
    total,
    grid,
    field,
    index: shell.menu.index,
    look: shell.look,
    iconSizes: shell.game.iconSizes(),
    focus: shell.menuFocus,
  };
  const handlers = {
    select: (entry) => {
      if (shell.menu.view === "spaces") {
        chooseDefaultRow(shell, entry);
        return;
      }
      if (shell.menu.view === PATH_KEY) return;
      if (shell.menu.view === FRAME_VIEW) {
        openKindPicker(shell, entry.key);
        return;
      }
      const kind = kindOfView(shell.menu.view);
      if (kind !== null) {
        chooseFrame(shell, kind, entry);
        return;
      }
      shell.closeMenu();
      START_ACTIONS[entry.key]?.(shell);
    },
    move: (index) => moveMenu(shell, index),
    hover: (index) => hoverMenu(shell, index),
    leave: (index) => leaveChoice(shell, index),
    scroll: (pixels) => scrollMenu(shell, pixels),
    close: (_cx, event) => dismissMenu(shell, event?.position),
    back: () => leaveFrameView(shell),
  };
  return [div().absolute().left(spot.left).top(spot.top).child(renderStartMenu(state, handlers))];
}

/** @param {PokeCode} shell */
function card(shell, rects) {
  if (!shell.cardUp) return [];
  const state = {
    look: shell.look,
    fonts: shell.look.fonts,
    limits: limitsNow(shell),
    usage: shell.link.state.usage,
    now: Date.now(),
    live: linkLive(shell.link.lostAt?.() ?? null, Date.now()),
    chatOpen: shell.ui.open,
    cardWhenHidden: shell.pokecode.usage?.cardWhenHidden !== false,
    dismissedTier: shell.dismissedTier,
    bannerAt: usageOptions(shell).bannerAt,
    rect: rects.usageCard,
    opacity: shell.cardOpacity,
    reduceMotion: shell.reduced(),
    chatIds: chatIds(shell),
  };
  return [renderUsageCard(state, { open: () => shell.showPage("usage") })];
}

/** @param {PokeCode} shell */
export function zoomToastLayer(shell, rects, t) {
  const toast = shell.zoomToast.view();
  if (toast === null) return [];
  const rect = placeToast(rects, toast.text, [rects.startMenu, ...benchCovers(shell.ui, rects)]);
  if (rect === null) return [];
  const look = shell.look;
  return [
    renderZoomToast({
      ...toast,
      rect,
      t,
      style: look.style,
      frame: look.frame,
      fonts: look.fonts,
      fade: fadePolicy(shell.reduced(), "zoom"),
      policy: shell.drawerPolicy(),
    }),
  ];
}

/** @param {PokeCode} shell */
export function pillMenuLayer(shell) {
  const paint = paintOf(shell.look ?? {});
  if (shell.pillMenu === null || paint === null) return [];
  return [
    menuPopup({
      id: "pill-menu",
      menu: shell.pillMenu,
      paint,
      look: shell.look,
      focus: shell.pillMenuFocus,
      onPick: (item) => pickPillMenu(shell, item),
      onKey: (event, cx) => keyPillMenu(shell, event, cx),
      onDismiss: () => dismissPillMenu(shell),
    }),
  ];
}

/** @param {PokeCode} shell */
function benchLayer(shell) {
  if (shell.bench === null) return [];
  return [shell.bench];
}

/** @param {PokeCode} shell */
export function dragLayerView(shell) {
  if (shell.dragLayer === null || !shell.dragShown) return [];
  return [shell.dragLayer];
}

/** @param {PokeCode} shell */
export function layers(shell, t) {
  if (!shell.ready) return [];
  const rects = frameRects(shell);
  const colors = tokens(shell.look.mode);
  if (!rects || colors === null) return [];
  const hud = hudState(shell, rects, colors);
  const plan = planHud(hud).plan;
  const drawn = panel(shell, t, rects, plan);
  const island = radioIsland(shell, rects, plan, colors);
  shell.frame = {
    rects,
    plan,
    extras: [...drawn.extras, ...island.extras, ...benchCovers(shell.ui, rects)],
  };
  return [
    renderHud(hud, hudHandlers(shell)),
    ...benchLayer(shell),
    ...drawn.layers,
    shell.sidebar,
    shell.chat,
    ...card(shell, rects),
    ...island.layers,
    ...zoomToastLayer(shell, rects, colors),
    ...startMenu(shell, rects),
    ...renderFocusLabel(hud, hudHandlers(shell)),
    ...pillMenuLayer(shell),
    ...dragLayerView(shell),
  ];
}

/** @param {PokeCode} shell */
export function icon(shell, name, size) {
  const box = iconBox(name, shell.game.iconSizes());
  const scale = size / SIZES.startMenu.icon;
  return image(box.file)
    .w(Math.round(box.width * scale))
    .h(Math.round(box.height * scale))
    .flex_none();
}
