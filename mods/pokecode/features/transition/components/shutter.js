import { div } from "gpui-kit";

const EDGES = {
  top: (el) => el.top(0),
  bottom: (el) => el.bottom(0),
};
const INK = "#000000";

export function shutter(size, closed, policy) {
  const height = closed ? Math.ceil(size.height / 2) : 0;
  return Object.entries(EDGES).map(([name, anchor]) =>
    anchor(div().id(`pokecode-shutter-${name}`).absolute().left(0))
      .w(size.width)
      .h(height)
      .bg(INK)
      .transition("height", policy)
  );
}
