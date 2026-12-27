import { div, image } from "gpui-kit";
import { DEFAULT_STYLE, FILE_BY_PHASE, battleFile, coverFit, maskAt } from "../utils/battle.js";
import { shutter } from "./shutter.js";

function battle(size, name, at) {
  if (!(name in FILE_BY_PHASE) || at === null) return [];
  const fit = coverFit(size);
  const art = image(battleFile(maskAt(at), name))
    .absolute()
    .left(fit.left)
    .top(fit.top)
    .w(fit.width)
    .h(fit.height);
  return [
    div()
      .id(`pokecode-wipe-${name}-${at}`)
      .absolute()
      .left(0)
      .top(0)
      .w(size.width)
      .h(size.height)
      .overflow_hidden()
      .child(art),
  ];
}

function black(size, name, _at, policy) {
  return shutter(size, name === "closing", policy);
}

const CURTAIN_BY_STYLE = { battle, shutter: black };

export function curtain(style, size, name, at, policy) {
  return (CURTAIN_BY_STYLE[style] ?? CURTAIN_BY_STYLE[DEFAULT_STYLE])(size, name, at, policy);
}
