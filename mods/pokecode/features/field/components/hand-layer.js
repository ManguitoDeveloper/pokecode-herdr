import { View, div, image } from "gpui-kit";
import { spritePath } from "../../../shared/assets/assets.js";

/** @param {{ x: number, y: number, pose: { file: string, size: number[], hotspot: number[] } }} hand */
export function glove({ x, y, pose }) {
  const [width, height] = pose.size;
  const [hx, hy] = pose.hotspot;
  return div()
    .absolute()
    .left(x - hx)
    .top(y - hy)
    .w(width)
    .h(height)
    .child(image(spritePath("hand", pose.file)).w(width).h(height));
}

export class HandView extends View {
  init(props) {
    this.props = props;
  }

  render() {
    const { hand } = this.props.slot;
    return hand === null ? div().absolute() : glove(hand);
  }
}
