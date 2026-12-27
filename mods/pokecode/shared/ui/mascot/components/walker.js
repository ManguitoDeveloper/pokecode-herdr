import { View, div } from "gpui-kit";
import { mascotClock } from "../controllers/clock.js";
import { mascotWalk } from "../mascot.js";

export class MascotWalker extends View {
  init(props) {
    this.props = props;
  }

  update(props) {
    this.props = props;
  }

  render() {
    return mascotClock.observe("walk", () =>
      div().relative().w_full().h_full().child(mascotWalk(this.props?.mascot))
    );
  }
}
