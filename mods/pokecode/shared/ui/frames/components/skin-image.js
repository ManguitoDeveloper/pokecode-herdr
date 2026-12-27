import { image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { uiPath } from "../../../assets/assets.js";
import { EDGE_LONG } from "../../../theme/window-skin.js";

const COPIES = 2;

export function skinImage(folder, spot) {
  const { native } = spot;
  const file = uiPath("windowskin", `${folder}/${spot.piece}.png`);
  const one = () => image(file).w(native.width).h(native.height).flex_none();
  if (native.width !== EDGE_LONG) return one();
  return h_flex()
    .flex_none()
    .children(Array.from({ length: COPIES }, one));
}
