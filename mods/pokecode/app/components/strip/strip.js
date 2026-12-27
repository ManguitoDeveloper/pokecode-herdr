import { div } from "gpui-kit";

export function stripEl(colors) {
  return div().id("strip").size_full().bg(colors.canvas);
}
