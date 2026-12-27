import { uiPath } from "../../../../shared/assets/assets.js";
import { MOTION, SIZES } from "../../../../shared/theme/tokens.js";

const SQUARE = Object.freeze([40, 40]);
const GLYPH = Object.freeze([32, 32]);

export const SPRITE_SIZES = Object.freeze({
  team: SQUARE,
  map: SQUARE,
  trainer: SQUARE,
  camp: SQUARE,
  home: SQUARE,
  files: SQUARE,
  changes: SQUARE,
  gallery: SQUARE,
  prs: SQUARE,
  containers: SQUARE,
  menu: SQUARE,
  chat: SQUARE,
  sun: GLYPH,
  moon: GLYPH,
});

export const THEME_SPRITE = Object.freeze({ dark: "sun", light: "moon" });
export const HUD_FOCUS_IDS = Object.freeze([
  "team",
  "map",
  "trainer",
  "camp",
  "home",
  "files",
  "changes",
  "gallery",
  "prs",
  "containers",
  "theme",
  "menu",
  "chat",
  "radio",
]);

export const hasSprite = (name) => Object.hasOwn(SPRITE_SIZES, name);

export function spriteRole(pill, mode) {
  if (pill.kind === "theme") return THEME_SPRITE[mode] ?? THEME_SPRITE.dark;
  return pill.icon;
}

export function spriteFile(mode, role, tilted) {
  const name = tilted ? `${role}-tilt` : role;
  return uiPath("hud", `${mode === "light" ? "light" : "dark"}/${name}.png`);
}

export function spriteMotion({ hover = false, press = false, reduceMotion = false }) {
  const hud = MOTION.hud;
  if (reduceMotion) {
    if (press) return { scale: 1, tilted: false, policy: hud.reduced };
    if (hover) return { scale: hud.reducedScale, tilted: false, policy: hud.reduced };
    return { scale: 1, tilted: false, policy: hud.reduced };
  }
  if (press) return { scale: hud.pressScale, tilted: true, policy: hud.press };
  if (hover) return { scale: hud.hoverScale, tilted: true, policy: hud.hover };
  return { scale: 1, tilted: false, policy: hud.leave };
}

export function layerPolicy(policy, shown, onTop) {
  if (onTop) return policy;
  if (shown) return MOTION.hud.reduced;
  return { ...MOTION.hud.reduced, delay: policy.duration };
}

export function spriteBox(role, scale, zone = SIZES.hud.height, height = SIZES.hud.height) {
  const [width, tall] = SPRITE_SIZES[role];
  const w = Math.round(width * scale);
  const h = Math.round(tall * scale);
  return {
    left: Math.round((zone - w) / 2),
    top: Math.round((height - h) / 2),
    width: w,
    height: h,
  };
}
