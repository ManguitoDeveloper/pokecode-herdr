import { SPINNER } from "../theme/tokens.js";

export const MOD_DIR = "mods/pokecode";
const ASSET_REL = "assets";
const ASSET_DIR = `${MOD_DIR}/${ASSET_REL}`;

const SPRITE_REL = `${ASSET_REL}/sprites`;
const FIELD_REL = `${ASSET_REL}/field`;
const SOUND_REL = `${ASSET_REL}/sounds`;
const MUSIC_REL = `${ASSET_REL}/music`;
const SOUND_EXT = ".mp3";

export const modPath = (rel) => `${MOD_DIR}/${rel}`;
export const musicIn = (dir) => `${dir}/${MUSIC_REL}`;
export const spritesIn = (dir) => `${dir}/${SPRITE_REL}`;
export const spriteIn = (dir, rel) => `${spritesIn(dir)}/${rel}`;
export const spriteRel = (rel) => `${SPRITE_REL}/${rel}`;
export const spritePath = (dex, file) => spriteIn(MOD_DIR, `${dex}/${file}`);
export const spriteOf = (rel) => spriteIn(MOD_DIR, rel);
export const fieldIn = (dir, rel) => `${dir}/${FIELD_REL}/${rel}`;
export const fieldRel = (rel) => `${FIELD_REL}/${rel}`;
export const fieldPath = (file) => fieldIn(MOD_DIR, file);
export const uiPath = (group, file) => `${ASSET_DIR}/ui/${group}/${file}`;
export const paperPath = (id, piece, scale) => uiPath("mail", `${id}/${piece}@${scale}x.png`);
export const glyphIn = (dir, name) => `${dir}/${ASSET_REL}/ui/glyphs/${name}.svg`;
export const fileIconPath = (file) => uiPath("file-icons", file);
export const soundPath = (kind, file) => `${SOUND_REL}/${kind}/${file}${SOUND_EXT}`;
export const soundKey = (path) => path.slice(`${SOUND_REL}/`.length, -SOUND_EXT.length);

export const SOUND_MANIFEST = `${SOUND_REL}/manifest.json`;

/** @type {Readonly<import("./assets.types.js").StaticAssets>} */
export const ASSETS = Object.freeze({
  krabby18: uiPath("krabby", "krabby-18@2x.png"),
  krabby36: uiPath("krabby", "krabby-36@2x.png"),
  krabbyIcon: uiPath("krabby", "krabby-icon.png"),
  terminalIcon: uiPath("icons", "terminal@half.png"),
  logoNight: uiPath("logo", "mareep-night@2x.png"),
  logoCream: uiPath("logo", "mareep-cream@2x.png"),
});

/** @type {Readonly<import("./assets.types.js").ChipAssets>} */
export const CHIP_ASSETS = Object.freeze({
  terminal: { path: "mods/workspace-chrome/terminal.svg", size: [14, 14] },
  spinner: SPINNER,
  plus: "mods/workspace-chrome/plus.svg",
  close: "mods/workspace-chrome/x.svg",
});
