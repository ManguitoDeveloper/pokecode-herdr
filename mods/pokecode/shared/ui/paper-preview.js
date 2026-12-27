import { div, image } from "gpui-kit";
import { v_flex } from "gpui-base";
import { paperPath } from "../assets/assets.js";
import { paperOf } from "../theme/paper/paper.js";

const THUMB = Object.freeze({ width: 32, height: 24 });
const SHEET = Object.freeze({ width: 256, height: 192 });

function piece(id, name, size) {
  return image(paperPath(id, name, 1))
    .flex_none()
    .w(size.width)
    .h(size.height);
}

export function paperThumb(id, box) {
  return div()
    .flex_none()
    .w(box.width)
    .h(box.height)
    .flex()
    .items_center()
    .justify_center()
    .child(
      image(paperPath(id, "thumb", 2))
        .flex_none()
        .w(THUMB.width)
        .h(THUMB.height)
    );
}

export function paperSheet(id) {
  const paper = paperOf(id);
  if (paper === null) return null;
  const copies = (paper.natural * paper.pitch) / paper.step;
  const band = { width: SHEET.width, height: paper.step };
  const sheet = v_flex()
    .relative()
    .flex_none()
    .w(SHEET.width)
    .h(SHEET.height)
    .child(piece(id, "top", { width: SHEET.width, height: paper.top }))
    .children(Array.from({ length: copies }, () => piece(id, "band", band)))
    .child(piece(id, "bottom", { width: SHEET.width, height: paper.bottom }));
  if (paper.overlay === null) return sheet;
  const { x, y, width, height } = paper.overlay;
  return sheet.child(piece(id, "overlay", { width, height }).absolute().left(x).top(y));
}
