import { View, div, image } from "gpui-kit";
import { MOTION } from "../../../shared/theme/tokens.js";

const BUSH_ALPHA = 0.5;

const picture = (url, top, { width, height }) =>
  image(url).absolute().left(0).top(top).w(width).h(height);

function strip(look, { part, from, span }) {
  const { layers, width, mark } = look;
  return div()
    .absolute()
    .left(0)
    .top(from)
    .w(width)
    .h(span)
    .overflow_hidden()
    .children(
      layers.map((url, at) => picture(url, -from, look).id(`${mark}-${part}-${layers.length - at}`))
    );
}

/** @param {{ layers: string[], width: number, height: number, cut?: number, mark?: string }} look */
export function layerImages(look) {
  const { layers, height, cut } = look;
  if (cut === undefined) return layers.map((url) => picture(url, 0, look));
  return [
    strip(look, { part: "top", from: 0, span: cut }),
    strip(look, { part: "bottom", from: cut, span: height - cut }).opacity(BUSH_ALPHA),
  ];
}

export class WalkerView extends View {
  init(props) {
    this.props = props;
  }

  render() {
    const { slot } = this.props;
    const lift = slot.hopping ? slot.hop : 0;
    const lifted = div()
      .absolute()
      .left(0)
      .top(-lift)
      .w(slot.width)
      .h(slot.height)
      .when(slot.springs, (el) => el.spring("top", MOTION.liftSpring))
      .children(layerImages(slot));
    return div().relative().w_full().h_full().child(lifted);
  }
}
