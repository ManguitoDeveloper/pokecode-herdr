import { uiPath } from "../../assets/assets.js";
import { DEFAULT_MASCOT } from "./harness.js";
import { MASCOT_ART } from "./mascots.data.js";

const PICTURE_FILE = Object.freeze({
  small: (id) => `${id}-18@2x.png`,
  large: (id) => `${id}-36@2x.png`,
  sleep: () => "sleep-19x14@2x.png",
});

/** @param {string} [mascot] */
export function knownMascot(mascot) {
  return Object.hasOwn(MASCOT_ART, mascot) ? mascot : DEFAULT_MASCOT;
}

/** @param {string} [mascot] */
export function mascotArt(mascot) {
  return MASCOT_ART[knownMascot(mascot)];
}

/**
 * @param {string | undefined} mascot
 * @param {string} file
 */
export function mascotFile(mascot, file) {
  return uiPath(knownMascot(mascot), file);
}

/**
 * @param {string | undefined} mascot
 * @param {keyof typeof PICTURE_FILE} kind
 */
export function mascotPicture(mascot, kind) {
  const id = knownMascot(mascot);
  return { path: mascotFile(id, PICTURE_FILE[kind](id)), size: MASCOT_ART[id][kind] };
}
