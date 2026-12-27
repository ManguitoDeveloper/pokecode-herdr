import { View, div, image } from "gpui-kit";
import { MOTION } from "../../../shared/theme/tokens.js";

/** @param {{ layers: string[], width: number, height: number }} look */
export function layerImages({ layers, width, height }) {
  return layers.map((url) => image(url).absolute().left(0).top(0).w(width).h(height));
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
