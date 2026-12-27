import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { WINDOWSKIN } from "../../shared/theme/frame-kinds.js";
import { INSTANT, glassFillFor, glassSurface, ownsWheel, shield } from "../../shared/ui/glass.js";
import { skinnedTokens, stylePanel } from "../../shared/ui/style-kit.js";
import { radioPillParts } from "../radio/components/page/page.js";
import { skinRoom } from "../radio/components/island/island.model.js";
import { MOTION, SIZES } from "../../shared/theme/tokens.js";
import { focusRing, selectedDot, spriteLayer } from "./components/sprite/sprite.js";
import { titlePillContent } from "./components/title-pill/title-pill.js";
import { HUD_ID, dot, label, monoLabel } from "./components/parts/parts.js";
import {
  LABELS,
  OVERFLOW_PILL,
  PILL,
  PILL_VIEW,
  buildPills,
  layout,
  pillRect,
} from "./hud.model.js";
import {
  layerPolicy,
  spriteBox,
  spriteFile,
  spriteMotion,
  spriteRole,
} from "./components/sprite/sprite.model.js";

const ACTIVATE_KEYS = new Set(["enter", "space", " "]);
const FOCUS_KINDS = new Set(["radio"]);

function context(state, handlers) {
  const fonts = state.fonts ?? {};
  return {
    state,
    handlers,
    t: state.t,
    pixel: fonts.pixel ?? fonts.body ?? null,
    mono: fonts.mono ?? null,
  };
}

function iconOf(c, pill) {
  if (!pill.icon) return null;
  return c.state.icon?.(pill.icon, pill.iconSize) ?? null;
}

function withIcon(c, pill, iconOnly, extra = []) {
  const icon = iconOf(c, pill);
  const parts = [];
  if (icon) parts.push(icon);
  if (!iconOnly || !icon) parts.push(label(c, pill.label, c.t.t1));
  return [...parts, ...extra];
}

function changesBadge(c, pill) {
  if (!pill.badge) return [];
  const [added, removed] = pill.badge.split(" ");
  return [
    h_flex()
      .gap(PILL.badgeGap)
      .child(monoLabel(c, added, c.t.mint))
      .child(monoLabel(c, removed, c.t.red)),
  ];
}

function homeParts(c, pill, iconOnly) {
  return withIcon(c, pill, iconOnly || pill.icon !== null);
}

const PARTS_BY_KIND = {
  menus: (c, pill, iconOnly) => withIcon(c, pill, iconOnly),
  home: homeParts,
  files: (c, pill, iconOnly) => withIcon(c, pill, iconOnly),
  changes: (c, pill, iconOnly) => withIcon(c, pill, iconOnly, changesBadge(c, pill)),
  gallery: (c, pill, iconOnly) => withIcon(c, pill, iconOnly),
  prs: (c, pill, iconOnly) => withIcon(c, pill, iconOnly),
  containers: (c, pill, iconOnly) => withIcon(c, pill, iconOnly),
  radio: (c, pill) => radioPillParts({ fonts: c.state.fonts ?? {}, t: c.t }, pill.radio),
  overflow: (c, pill) => [label(c, pill.label, c.t.t1)],
};

const CLICK_BY_KIND = {
  menus: (h, pill) => (cx) => h.onMenu(pill.id, cx),
  home: (h) => (cx) => h.onHome(cx),
  files: (h, pill) => (cx) => h.onView(PILL_VIEW[pill.kind], cx),
  changes: (h, pill) => (cx) => h.onView(PILL_VIEW[pill.kind], cx),
  gallery: (h, pill) => (cx) => h.onView(PILL_VIEW[pill.kind], cx),
  prs: (h, pill) => (cx) => h.onView(PILL_VIEW[pill.kind], cx),
  containers: (h, pill) => (cx) => h.onView(PILL_VIEW[pill.kind], cx),
  theme: (h) => (cx) => h.onTheme(cx),
  menu: (h) => (cx) => h.onStartMenu(cx),
  overflow: (h) => (cx) => h.onStartMenu(cx),
  chat: (h) => (cx) => h.onShowChat(cx),
  radio: (h) => (cx) => h.onRadio(cx),
};

const menuPress = (h, pill) => (event, cx) => {
  cx.stop_propagation();
  h.onPillMenu?.(pill, event.position, cx);
};

const MENU_BY_KIND = {
  radio: menuPress,
  theme: menuPress,
  home: menuPress,
  chat: menuPress,
};

const menuOf = (h, pill) => MENU_BY_KIND[pill.kind]?.(h, pill) ?? null;

const ACTIVE_BY_KIND = {
  menus: (state, pill) => state.openMenu === pill.id,
  files: (state, pill) => state.bench === PILL_VIEW[pill.kind],
  changes: (state, pill) => state.bench === PILL_VIEW[pill.kind],
  gallery: (state, pill) => state.bench === PILL_VIEW[pill.kind],
  prs: (state, pill) => state.bench === PILL_VIEW[pill.kind],
  containers: (state, pill) => state.bench === PILL_VIEW[pill.kind],
  menu: (state) => state.startMenu === true,
};

const SKIN_BY_KIND = {
  radio: (state) => state.radioSkin ?? null,
};

const HOVER_BY_KIND = {
  radio: (h) => (hovered, cx) => h.onRadioHover?.(hovered, cx),
};

const NAME_BY_KIND = {
  radio: (pill) => `${LABELS.radio}: ${pill.radio.title}`,
};

const TIPS = {
  overflow: () => "More",
  theme: (state) => (state.mode === "dark" ? "Light mode" : "Dark mode"),
  home: () => "Home",
};

const tipOf = (state, pill) => TIPS[pill.kind]?.(state, pill) ?? pill.label;

export function planHud(state) {
  const { working, blocked, helpers, mascots, menus, changes, chatOpen, unread, radio, hasIcon } =
    state;
  const radioRoom = skinRoom(state.radioSkin ?? null);
  const pills = buildPills({
    working,
    blocked,
    helpers,
    mascots,
    menus,
    changes,
    chatOpen,
    unread,
    radio,
    radioRoom,
    hasIcon,
  });
  return { pills, plan: layout(state.rect.width, pills) };
}

function focusOf(state, pill) {
  if (!FOCUS_KINDS.has(pill.kind)) return null;
  return state.hudFocus?.(pill.id) ?? null;
}

const pillKeys = (handlers, press) => (event, cx) => {
  if (ACTIVATE_KEYS.has(event.key)) return press(cx);
  if (event.key === "escape") return handlers.onRadioEscape?.(cx);
  return handlers.onHudProbe?.(cx);
};

function pillContent(c, pill, iconOnly, rect, skin) {
  const { state, handlers, t } = c;
  const press = CLICK_BY_KIND[pill.kind]?.(handlers, pill) ?? null;
  const menu = menuOf(handlers, pill);
  const hover = HOVER_BY_KIND[pill.kind]?.(handlers) ?? null;
  const name = NAME_BY_KIND[pill.kind]?.(pill) ?? null;
  const focus = focusOf(state, pill);
  const focused = focus?.is_focused() === true;
  const active = ACTIVE_BY_KIND[pill.kind]?.(state, pill) ?? false;
  const tip = TIPS[pill.kind]?.(state, pill) ?? null;
  const parts = PARTS_BY_KIND[pill.kind](c, pill, iconOnly);
  const room = skinRoom(skin);
  const framed = skin !== null;
  return h_flex()
    .id(`${HUD_ID}-${pill.id}-hit`)
    .absolute()
    .left(0)
    .top(0)
    .w(rect.width)
    .h(rect.height)
    .items_center()
    .justify_center()
    .gap(PILL.iconGap)
    .when(framed, (el) => el.pl(room.left).pt(room.top).pr(room.right).pb(room.bottom))
    .rounded(framed ? SIZES.radius.control : rect.height / 2)
    .text_color(active ? t.blue : t.t1)
    .on_mouse_down("left", shield)
    .when(menu !== null, (el) => el.on_mouse_down("right", menu))
    .when(active, (el) => el.bg(t.selected).border(1).border_color(t.selectedRing))
    .when(press !== null, (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .active((s) => s.bg(t.raise2))
        .on_click((_event, cx) => press(cx))
    )
    .when(tip !== null || iconOnly, (el) => el.tooltip(tip ?? pill.label))
    .when(hover !== null, (el) => el.on_hover(hover))
    .when(name !== null, (el) => el.accessibility_label(name))
    .when(focus !== null, (el) =>
      el
        .track_focus(focus)
        .tab_stop(true)
        .on_key_down(pillKeys(handlers, press))
        .on_key_up((_event, cx) => handlers.onHudProbe?.(cx))
    )
    .when(focused, (el) =>
      el
        .on_mouse_down_out((_event, cx) => handlers.onHudProbe?.(cx))
        .child(focusRing(t, rect.width, rect.height))
    )
    .children(parts);
}

function spriteButton(c, pill, placed) {
  const { state, handlers, t } = c;
  const rect = pillRect(state.rect, placed);
  const role = spriteRole(pill, state.mode);
  const motion = spriteMotion({
    hover: state.hudHover === pill.id,
    press: state.hudPress === pill.id,
    reduceMotion: state.reduceMotion === true,
  });
  const box = spriteBox(role, motion.scale);
  const focus = state.hudFocus?.(pill.id) ?? null;
  const focused = focus?.is_focused() === true;
  const press = CLICK_BY_KIND[pill.kind](handlers, pill);
  const menu = menuOf(handlers, pill);
  const active = ACTIVE_BY_KIND[pill.kind]?.(state, pill) ?? false;
  const tip = tipOf(state, pill);
  const id = `${HUD_ID}-${pill.id}`;
  const hit = div()
    .id(`${id}-hit`)
    .absolute()
    .left(0)
    .top(0)
    .w(rect.width)
    .h(rect.height)
    .cursor_pointer()
    .tooltip(tip)
    .accessibility_label(tip)
    .on_mouse_down("left", (_event, cx) => {
      cx.stop_propagation();
      handlers.onHudPress?.(pill.id, true, cx);
    })
    .on_mouse_up("left", (_event, cx) => handlers.onHudPress?.(pill.id, false, cx))
    .when(menu !== null, (el) => el.on_mouse_down("right", menu))
    .on_hover((hovered, cx) => handlers.onHudHover?.(pill.id, hovered, cx))
    .on_click((_event, cx) => press(cx))
    .when(focus !== null, (el) =>
      el
        .track_focus(focus)
        .tab_stop(true)
        .on_key_down(pillKeys(handlers, press))
        .on_key_up((_event, cx) => handlers.onHudProbe?.(cx))
    )
    .when(focused, (el) => el.on_mouse_down_out((_event, cx) => handlers.onHudProbe?.(cx)))
    .child(
      spriteLayer(
        spriteFile(state.mode, role, false),
        box,
        !motion.tilted,
        motion.policy,
        layerPolicy(motion.policy, !motion.tilted, false)
      )
    )
    .child(
      spriteLayer(
        spriteFile(state.mode, role, true),
        box,
        motion.tilted,
        motion.policy,
        layerPolicy(motion.policy, motion.tilted, true)
      )
    )
    .when(ACTIVE_BY_KIND[pill.kind] !== undefined, (el) =>
      el.child(
        selectedDot(
          t,
          SIZES.hud.height,
          active,
          state.reduceMotion === true ? MOTION.hud.reduced : MOTION.hud.dotFade
        )
      )
    )
    .when(pill.badge !== null && pill.badge !== undefined, (el) => el.child(badgeChip(c, pill)))
    .when(pill.unread === true, (el) => el.child(unreadDot(c)))
    .when(focused, (el) => el.child(focusRing(t, rect.width, rect.height)));
  return div()
    .id(id)
    .absolute()
    .left(rect.left)
    .top(rect.top)
    .w(rect.width)
    .h(rect.height)
    .transition("left", state.policy ?? INSTANT)
    .child(hit);
}

function unreadDot(c) {
  return dot(c, "unread", c.t.blue, false)
    .absolute()
    .left(SIZES.hud.height - PILL.dot)
    .top(0)
    .border(1)
    .border_color(c.t.halo);
}

function badgeChip(c, pill) {
  const { t, state } = c;
  return h_flex()
    .absolute()
    .left(SIZES.hud.height + PILL.badgeGap)
    .top((SIZES.hud.height - SIZES.hud.labelHeight) / 2)
    .w(pill.badgeWidth)
    .h(SIZES.hud.labelHeight)
    .items_center()
    .justify_center()
    .rounded(SIZES.radius.control)
    .bg(glassFillFor(t, "glassPill", state.style, false))
    .children(changesBadge(c, pill));
}

function plate(c, { id, rect, transitions, content, skin, radius }) {
  const { state } = c;
  const { style, frame, family } = skin ?? {
    style: state.style,
    frame: state.frame,
    family: WINDOWSKIN,
  };
  return glassSurface({
    id: `${HUD_ID}-${id}`,
    rect,
    token: "glassPill",
    t: c.t,
    style,
    frame,
    family,
    inset: false,
    blur: state.blur ?? null,
    world: state.world ?? null,
    zoom: state.zoom ?? 1,
    radius,
    transitions,
    inner: state.policy ?? INSTANT,
    content,
  });
}

const DRAW_BY_KIND = { status: titlePillContent };

const RADIUS_BY_KIND = { status: SIZES.titlePill.radius };

function pillElement(c, pill, placed, iconOnly) {
  if (pill.sprite) return spriteButton(c, pill, placed);
  const { state } = c;
  const rect = pillRect(state.rect, placed);
  const skin = SKIN_BY_KIND[pill.kind]?.(state) ?? null;
  const inked = { ...c, t: skinnedTokens(c.t, skin) };
  return plate(c, {
    id: pill.id,
    rect,
    transitions: [["left", state.policy ?? INSTANT]],
    content: (DRAW_BY_KIND[pill.kind] ?? pillContent)(inked, pill, iconOnly, rect, skin),
    skin,
    radius: RADIUS_BY_KIND[pill.kind] ?? rect.height / 2,
  });
}

export function renderHud(state, handlers) {
  const c = context(state, handlers);
  const { pills, plan } = planHud(state);
  const byId = new Map([...pills, OVERFLOW_PILL].map((pill) => [pill.id, pill]));
  const items = plan.shown.map((placed) => {
    const pill = byId.get(placed.id);
    return pillElement(c, pill, placed, plan.compact && pill.compact !== undefined);
  });
  return div().absolute().inset_0().children(items);
}

function focusChip(c, text, rect) {
  const { t, state } = c;
  const { labelGap, labelHeight } = SIZES.hud;
  const chip = div()
    .flex()
    .items_center()
    .h(labelHeight)
    .px(SIZES.space[1])
    .rounded(SIZES.radius.control)
    .bg(glassFillFor(t, "glassPill", state.style, false))
    .border(1)
    .border_color(t.keyline)
    .child(label(c, text, t.t1));
  return ownsWheel(div())
    .id(`${HUD_ID}-focus-label`)
    .absolute()
    .left(rect.left - SIZES.hud.labelSlack)
    .top(rect.top + rect.height + labelGap)
    .w(rect.width + 2 * SIZES.hud.labelSlack)
    .flex()
    .justify_center()
    .child(chip);
}

export function renderFocusLabel(state, handlers) {
  const c = context(state, handlers);
  const { pills, plan } = planHud(state);
  const byId = new Map(pills.map((pill) => [pill.id, pill]));
  const placed = plan.shown.find(
    (entry) =>
      byId.get(entry.id)?.sprite === true && state.hudFocus?.(entry.id)?.is_focused() === true
  );
  if (placed === undefined) return [];
  const pill = byId.get(placed.id);
  const rect = pillRect(state.rect, placed);
  return [focusChip(c, tipOf(state, pill), rect)];
}

export function renderZoomToast(state) {
  const { rect, text, opacity, t, style, frame, fade, policy } = state;
  const c = context(state, {});
  const panel = stylePanel(
    div().id(`${HUD_ID}-zoom-toast`),
    { t, style, frame },
    {
      token: "glassPill",
      radius: rect.height / 2,
      inset: false,
      veil: true,
      width: rect.width,
      height: rect.height,
    }
  );
  return ownsWheel(panel)
    .absolute()
    .left(rect.left)
    .top(rect.top)
    .w(rect.width)
    .h(rect.height)
    .flex()
    .items_center()
    .justify_center()
    .opacity(opacity)
    .transition("opacity", fade)
    .transition("left", policy)
    .child(label(c, text, t.t1));
}
