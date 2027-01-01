/** @import { PokeCode } from "../pokecode.js" */
import { shownLook } from "../controllers/look.js";
import { historyScope, suggestionOf } from "../controllers/composer-link.js";
import { chatIds, chatLeads } from "../controllers/active.js";
import { radioPill } from "../controllers/radio.js";
import { engineBox } from "../controllers/reason-card.js";
import { heldKey } from "../controllers/held.js";
import {
  chatParked,
  composerKey,
  drawerRects,
  cameraRegion,
  benchCovers,
  coveredBy,
  mapCovered,
  hudCovers,
} from "../pokecode.model.js";
import { viewKey } from "../../../features/chat/chat.model.js";
import { pillSkin } from "../../../features/radio/components/island/island.model.js";
import { hasOwnIcon } from "../../../shared/ui/menu.js";
import { workingSummary } from "../../../features/hud/utils/working.js";
import { hasSprite } from "../../../features/hud/components/sprite/sprite.model.js";
import { herdZone, SIDEBAR_TOP } from "../../../shared/ui/glass.js";
import { ownerOfPress } from "../../components/drag/utils/owner.js";
import { insetsOf } from "../../../shared/ui/style-kit.js";
import { windowActive } from "../../../shared/lib/io/front.js";

/** @param {PokeCode} shell */
export function drawerArgs(shell, extra = { menu: false, entries: [], card: false }) {
  return {
    sidebar: shell.ui.sidebar,
    open: chatShown(shell),
    docked: shell.dock.shown,
    width: shell.ui.width,
    railInset: menuInset(shell).width,
    ...extra,
  };
}

/** @param {PokeCode} shell */
function noticesOf(shell, active) {
  return [engineBox(shell, active), shell.screenLimits.get(shell.watched)?.at ?? null];
}

/** @param {PokeCode} shell */
function workingOf(shell) {
  return workingSummary({
    agents: shell.game.listed(),
    chats: chatLeads(shell),
    helpers: shell.game.helpers(),
    harnesses: shell.game.harnesses?.(),
  });
}

/** @param {PokeCode} shell */
export function signatureOf(shell, rects, active) {
  const helpers = shell.game.helpers().map((helper) => `${helper.key}:${helper.status}`);
  return JSON.stringify([
    windowActive(),
    { ...rects, bench: null },
    { ...shell.ui, bench: null },
    chatParked(shell.ui, shell.moved),
    shell.page,
    shell.agent?.key ?? null,
    shownLook(shell),
    active.chat,
    shell.expected?.tab ?? null,
    viewKey(active),
    composerKey(active.meta),
    active.meta?.cwd ?? null,
    historyScope(active),
    shell.inbox.seq,
    shell.openIssue?.reason ?? null,
    shell.dismissedTier,
    suggestionOf(shell, active),
    ...noticesOf(shell, active),
    heldKey(shell),
    shell.dock,
    shell.swapping,
    chatIds(shell),
    helpers,
    Object.values(workingOf(shell)),
    shell.progressSeq,
    shell.page === "radio" ? shell.radioSeq : null,
    shell.page === "progress" ? shell.progressHelpers(active).map((row) => row.time) : null,
  ]);
}

/** @param {PokeCode} shell */
export function hudState(shell, rects, t) {
  const look = shell.look;
  const radioSkin = pillSkin(shownLook(shell));
  const icons = shell.game.icons();
  return {
    rect: rects.hud,
    style: look.style,
    frame: look.frame,
    blur: shell.scene.blur,
    world: shell.scene.world,
    zoom: shell.scene.zoom,
    policy: shell.glassInner(),
    t,
    fonts: look.fonts,
    mode: look.mode,
    icon: (name, size) => shell.icon(name, size),
    hasIcon: (name) => hasOwnIcon(name) || hasSprite(name) || icons.has(`${name}@half.png`),
    ...workingOf(shell),
    radio: radioPill(shell),
    radioSkin,
    menus: shell.game.menus.map(({ tab, label }) => ({ id: tab, label, icon: tab })),
    changes: shell.changes.current(),
    chatOpen: shell.ui.open,
    unread: shell.link.summaries().some((chat) => chat.unread === true),
    reduceMotion: shell.reduced(),
    hudHover: shell.hud.hover,
    hudPress: shell.hud.press,
    hudFocus: (id) => shell.hudFocus.get(id) ?? null,
    openMenu: shell.game.picker.isOpen ? shell.game.picker.tab : null,
    bench: shell.ui.bench.open ? shell.ui.bench.view : null,
    startMenu: shell.menu.open,
  };
}

/** @param {PokeCode} shell */
export function frameRects(shell) {
  const size = shell.sizeOf();
  if (!size) return null;
  const shown = shell.menuShown();
  return drawerRects(
    size,
    drawerArgs(shell, {
      menu: shell.menu.open,
      entries: shown.entries,
      menuBox: shown.grid?.box ?? shown.box,
      menuInset: menuInset(shell),
      card: shell.cardUp,
    })
  );
}

/** @param {PokeCode} shell */
export function view(shell, size) {
  if (!size) return null;
  return cameraRegion(drawerRects(size, drawerArgs(shell)));
}

/** @param {PokeCode} shell */
export function sight(shell, size, covered = []) {
  if (!size) return null;
  const rects = drawerRects(size, drawerArgs(shell));
  return cameraRegion(rects, [...covered, ...benchCovers(shell.ui, rects)]);
}

/** @param {PokeCode} shell */
export function roam(shell, size, covered = []) {
  const rects = frameRects(shell);
  if (!size || !rects) return null;
  return herdZone(rects.free, rects, [...covered, ...benchCovers(shell.ui, rects)]);
}

/** @param {PokeCode} shell */
export function covers(shell, point) {
  if (shell.frame === null) return false;
  return (
    coveredBy(shell.frame.rects, point, [...shell.frame.extras, shell.peekRect]) ||
    hudCovers(shell.frame.plan, shell.frame.rects, point)
  );
}

/** @param {PokeCode} shell */
export function mapCoveredBy(shell) {
  return shell.frame !== null && mapCovered(shell.ui, shell.frame.rects);
}

/** @param {PokeCode} shell */
export function pressOwner(shell, point) {
  return ownerOfPress({ point, covered: shell.covers(point), rowBottom: SIDEBAR_TOP });
}

/** @param {PokeCode} shell */
export function menuInset(shell) {
  const { left, top, right, bottom } = insetsOf(shell.look?.style, shell.look?.frame);
  return { width: left + right, height: top + bottom };
}

/** @param {PokeCode} shell */
export function chatShown(shell) {
  return shell.ui.open && !shell.dock.shown;
}
