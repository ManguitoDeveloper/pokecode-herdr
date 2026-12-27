import { View, div } from "gpui-kit";
import { mascotClock } from "../controllers/clock.js";
import { mascotMark } from "../mascot.js";

export class MascotMark extends View {
  init(props) {
    this.props = props;
  }

  update(props) {
    this.props = props;
  }

  render() {
    const { mascot, status, scale, reduceMotion, clockKey } = this.props;
    return mascotClock.observe(clockKey, () =>
      div()
        .relative()
        .w_full()
        .h_full()
        .child(mascotMark(mascot, status, scale, reduceMotion))
    );
  }
}
