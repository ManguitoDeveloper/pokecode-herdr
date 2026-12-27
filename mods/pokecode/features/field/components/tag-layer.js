import { View, div } from "gpui-kit";

export class TagView extends View {
  init(props) {
    this.props = props;
  }

  render() {
    const { slot } = this.props;
    const body = slot.draw === null ? [] : slot.draw();
    return div().relative().w_full().h_full().children(body);
  }
}
