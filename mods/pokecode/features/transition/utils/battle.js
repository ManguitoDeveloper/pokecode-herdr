import { uiPath } from "../../../shared/assets/assets.js";

export const MASKS = ["battle", "battle2", "battle4", "image4"];
export const ART = { width: 768, height: 576 };
export const FILE_BY_PHASE = { closing: "close", opening: "open" };
export const DEFAULT_STYLE = "battle";
const REPAINTS_BY_STYLE = { battle: false, shutter: false };

export function maskAt(at, masks = MASKS) {
  return masks[Math.abs(Math.trunc(at)) % masks.length];
}

export function coverFit(size, art = ART) {
  const scale = Math.max(size.width / art.width, size.height / art.height);
  const width = art.width * scale;
  const height = art.height * scale;
  return { left: (size.width - width) / 2, top: (size.height - height) / 2, width, height };
}

export function battleFile(mask, name) {
  return uiPath("transitions", `${mask}-${FILE_BY_PHASE[name]}.webp`);
}

export function repaints(style) {
  return REPAINTS_BY_STYLE[style] ?? REPAINTS_BY_STYLE[DEFAULT_STYLE];
}
