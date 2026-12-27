import { div, image } from "gpui-kit";
import { WINDOWSKIN } from "../theme/frame-kinds.js";
import { MOTION, SIZES, glassFill } from "../theme/tokens.js";
import { titlePillLayout } from "../utils/title-pill.js";
import { NO_INSETS, frameInsets } from "./frames/frames.js";
import { gameLayers, isGame } from "./style-kit.js";

export const SIDEBAR_STATES = ["open", "rail", "hidden"];
export const INSTANT = Object.freeze({ duration: 1, easing: "linear" });

export const shield = (_event, cx) => cx.stop_propagation();

export const ownsWheel = (el) => el.on_scroll_wheel(shield).on_pinch(shield);

const MARGIN = SIZES.margin;
const OFFSCREEN = 40;
const BAND_STEPS = 12;
const BAND_STEP_PX = 1;
const TITLE = titlePillLayout(SIZES);
export const SIDEBAR_TOP = SIZES.hud.top + SIZES.topRow.height + MARGIN;

export const SIDEBAR_SLIDE = Object.freeze({ duration: MOTION.sidebarMs, easing: "ease-out" });
const MOTIONS = Object.freeze({
  chat: Object.freeze({ duration: MOTION.chatMs, easing: "ease-out" }),
  sidebar: SIDEBAR_SLIDE,
});
const FADES = Object.freeze({
  chat: Object.freeze({ duration: MOTION.chatFadeMs, easing: "ease-out" }),
  usage: Object.freeze({ duration: MOTION.usageFadeMs, easing: "ease-out" }),
  zoom: Object.freeze({ duration: MOTION.zoomToast.fadeMs, easing: "ease-out" }),
});

export function makeRect(left, top, width, height) {
  return Object.freeze({ left, top, width: Math.max(0, width), height: Math.max(0, height) });
}

export const ZERO_RECT = makeRect(0, 0, 0, 0);

const area = (rect) => rect.width * rect.height;

export function sameRect(a, b) {
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
}

export function sidebarWidth(state, railInset = 0) {
  if (state === "open") return SIZES.sidebar.width;
  if (state === "rail") return SIZES.sidebar.rail + railInset;
  return 0;
}

export function clampChatWidth(width, window) {
  const wanted = Number.isFinite(width) ? width : SIZES.chat.width;
  const widest = Math.min(SIZES.chat.max, Math.max(0, window.width - 2 * MARGIN));
  return Math.min(widest, Math.max(Math.min(SIZES.chat.min, widest), wanted));
}

function sidebarRect(window, state, railInset) {
  return makeRect(
    MARGIN,
    SIDEBAR_TOP,
    sidebarWidth(state, railInset),
    window.height - SIDEBAR_TOP - MARGIN
  );
}

function chatRect(window, open, width) {
  const left = open ? window.width - MARGIN - width : window.width + OFFSCREEN;
  return makeRect(left, MARGIN, width, window.height - 2 * MARGIN);
}

function freeRight(window, chatOpen, chatWidth, docked) {
  if (chatOpen) return window.width - MARGIN - chatWidth - MARGIN;
  if (docked) return window.width;
  return window.width - MARGIN;
}

function freeRect(window, state, railInset, chatOpen, chatWidth, docked) {
  const left = state === "hidden" ? MARGIN : MARGIN + sidebarWidth(state, railInset) + MARGIN;
  return makeRect(left, 0, freeRight(window, chatOpen, chatWidth, docked) - left, window.height);
}

function hudRect(free) {
  const { left, top } = TITLE.rect;
  return makeRect(left, top, free.left + free.width - left, SIZES.topRow.height);
}

function logoRect() {
  const { left, top, width, height } = TITLE.logo;
  return makeRect(left, top, width, height);
}

function menuRect(free, height, extra = 0) {
  if (!(height > 0)) return ZERO_RECT;
  const width = Math.min(SIZES.startMenu.width + extra, free.width);
  return makeRect(free.left + free.width - width, SIZES.startMenu.top, width, height);
}

function cardRect(window, free, shown) {
  if (!shown) return ZERO_RECT;
  const { width, height, bottom, right } = SIZES.usageCard;
  return makeRect(
    free.left + free.width - right - width,
    window.height - bottom - height,
    width,
    height
  );
}

function benchRect(window, free) {
  return makeRect(free.left, SIDEBAR_TOP, free.width, window.height - SIDEBAR_TOP - MARGIN);
}

export function layoutRects(window, drawers = {}) {
  const {
    sidebar = "open",
    chat = true,
    chatWidth = SIZES.chat.width,
    startMenu = 0,
    menuExtra = 0,
    usageCard = false,
    docked = false,
    railInset = 0,
  } = drawers;
  const width = clampChatWidth(chatWidth, window);
  const free = freeRect(window, sidebar, railInset, chat, width, docked);
  return {
    sidebar: sidebarRect(window, sidebar, railInset),
    chat: chatRect(window, chat, width),
    hud: hudRect(free),
    logo: logoRect(),
    free,
    startMenu: menuRect(free, startMenu, menuExtra),
    usageCard: cardRect(window, free, usageCard),
    bench: benchRect(window, free),
  };
}

export function blurPlacement(rect, zoom, world) {
  return {
    left: world.offset.x - rect.left,
    top: world.offset.y - rect.top,
    width: world.field.width * zoom,
    height: world.field.height * zoom,
  };
}

export function transitionPolicy(reduceMotion, drawer = "chat") {
  if (reduceMotion) return INSTANT;
  return MOTIONS[drawer] ?? MOTIONS.chat;
}

export function drawerSettleMs(reduceMotion) {
  return Math.max(
    transitionPolicy(reduceMotion, "chat").duration,
    transitionPolicy(reduceMotion, "sidebar").duration
  );
}

export function fadePolicy(reduceMotion, kind = "chat") {
  if (reduceMotion) return INSTANT;
  return FADES[kind] ?? FADES.chat;
}

export function glassPolicy(drawerMoved, drawerPolicy, worldPolicy) {
  if (drawerMoved) return drawerPolicy;
  return worldPolicy;
}

function padded(rect, by) {
  if (area(rect) === 0) return ZERO_RECT;
  return makeRect(rect.left - by, rect.top - by, rect.width + 2 * by, rect.height + 2 * by);
}

export function overlaps(a, b) {
  return (
    a.left < b.left + b.width &&
    b.left < a.left + a.width &&
    a.top < b.top + b.height &&
    b.top < a.top + a.height
  );
}

function carve(zone, block) {
  if (area(zone) === 0 || area(block) === 0 || !overlaps(zone, block)) return zone;
  const zoneRight = zone.left + zone.width;
  const zoneBottom = zone.top + zone.height;
  const blockRight = block.left + block.width;
  const blockBottom = block.top + block.height;
  const remains = [
    makeRect(zone.left, zone.top, block.left - zone.left, zone.height),
    makeRect(blockRight, zone.top, zoneRight - blockRight, zone.height),
    makeRect(zone.left, zone.top, zone.width, block.top - zone.top),
    makeRect(zone.left, blockBottom, zone.width, zoneBottom - blockBottom),
  ];
  return remains.reduce((best, next) => (area(next) > area(best) ? next : best), ZERO_RECT);
}

function hudBand(base, hud) {
  if (area(hud) === 0) return ZERO_RECT;
  return makeRect(base.left, base.top, base.width, hud.top + hud.height + MARGIN - base.top);
}

export function herdZone(free, rects, covered = []) {
  const base = makeRect(free.left, free.top, free.width, free.height - MARGIN);
  const blocks = [
    hudBand(base, rects.hud),
    padded(rects.startMenu, MARGIN),
    padded(rects.usageCard, MARGIN),
    ...covered,
  ];
  return blocks.reduce(carve, base);
}

export function glassFillFor(t, token, style, blurred) {
  if (style === "glass" && !blurred) return glassFill(t[token], "veil");
  return glassFill(t[token], style);
}

function applyTransitions(el, transitions) {
  return transitions.reduce((acc, [property, policy]) => acc.transition(property, policy), el);
}

export function roundedBands(height, radius, steps = BAND_STEPS) {
  const edge = Math.max(0, Math.min(radius, height / 2));
  if (edge === 0) return [{ inset: 0, top: 0, height }];
  const count = Math.max(1, Math.min(steps, Math.ceil(edge / BAND_STEP_PX)));
  const tops = Array.from({ length: count + 1 }, (_, at) =>
    Math.round(edge * (1 - Math.cos((at * Math.PI) / (2 * count))))
  );
  return [...new Set(tops)]
    .map((top) => ({
      inset: Math.ceil(edge - Math.sqrt(edge * edge - (edge - top) * (edge - top))),
      top,
      height: height - 2 * top,
    }))
    .filter((band) => band.height > 0);
}

export function blurLayers({ file, place, height, radius, inner = INSTANT }) {
  return roundedBands(height, radius).map((band) =>
    div()
      .absolute()
      .left(band.inset)
      .right(band.inset)
      .top(band.top)
      .h(band.height)
      .overflow_hidden()
      .child(
        image(file)
          .absolute()
          .left(place.left - band.inset)
          .top(place.top - band.top)
          .w(place.width)
          .h(place.height)
          .when(inner !== INSTANT, (el) => el.transition("left", inner).transition("top", inner))
      )
  );
}

export function fillLayer(color, radius) {
  return div().absolute().inset_0().rounded(radius).bg(color);
}

function surfaceRoot(id, rect, shielded) {
  return ownsWheel(
    div()
      .id(id)
      .absolute()
      .left(rect.left)
      .top(rect.top)
      .w(rect.width)
      .h(rect.height)
      .when(shielded, (el) => el.on_mouse_down("left", shield))
  );
}

function gameSurface({ id, rect, token, t, frame, family, transitions, inset, content, shielded }) {
  const room = inset ? frameInsets(frame, family) : NO_INSETS;
  const layers = gameLayers({
    frame,
    family,
    color: glassFill(t[token], "game"),
    width: rect.width,
    height: rect.height,
  });
  const body = div()
    .absolute()
    .left(room.left)
    .top(room.top)
    .right(room.right)
    .bottom(room.bottom)
    .child(content);
  return applyTransitions(surfaceRoot(id, rect, shielded).overflow_hidden(), transitions)
    .child(layers.fill)
    .child(body)
    .children(layers.frame);
}

export function glassSurface({
  id,
  rect,
  token,
  t,
  style,
  frame,
  family = WINDOWSKIN,
  blur = null,
  world = null,
  zoom = 1,
  radius = SIZES.radius.drawer,
  transitions = [],
  inner = INSTANT,
  inset = true,
  shielded = true,
  content,
}) {
  if (isGame(style))
    return gameSurface({
      id,
      rect,
      token,
      t,
      frame,
      family,
      transitions,
      inset,
      content,
      shielded,
    });
  const blurred = style === "glass" && blur !== null && world !== null;
  const place = blurPlacement(
    rect,
    zoom,
    world ?? { offset: { x: 0, y: 0 }, field: { width: 0, height: 0 } }
  );
  const root = surfaceRoot(id, rect, shielded).rounded(radius).overflow_hidden().shadow_lg();
  return applyTransitions(root, transitions)
    .when(blurred, (el) =>
      el.children(blurLayers({ file: blur, place, height: rect.height, radius, inner }))
    )
    .child(fillLayer(glassFillFor(t, token, style, blurred), radius))
    .child(content)
    .child(div().absolute().inset_0().rounded(radius).border(1).border_color(t.keyline))
    .when(style === "glass", (el) =>
      el
        .child(div().absolute().left(radius).right(radius).top(1).h(1).bg(t.highlight))
        .child(div().absolute().left(1).top(radius).bottom(radius).w(1).bg(t.highlightSide))
    );
}
