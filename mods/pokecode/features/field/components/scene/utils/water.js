import { assetFactor } from "../../../utils/camera.js";
import { fieldBox } from "../../../utils/pixel-box.js";

export function fxLive({ shown, covered, focused, reduced }) {
  return shown && focused && !covered && !reduced;
}

export function waterBoxes(entries, tile, zoom) {
  return entries.map(({ file, half, rect: [col, row, cols, rows] }) => ({
    file: assetFactor(zoom) === "half" && half ? half : file,
    ...fieldBox(zoom, col * tile, row * tile, cols * tile, rows * tile),
  }));
}
