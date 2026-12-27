export function withMenu(s, target, el) {
  return el.on_mouse_down("right", (event, cx) => {
    cx.stop_propagation();
    s.on.menu?.(target, event.position, cx);
  });
}
