import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, fonts, readTextFile, run, shared, theme } from "herdr";
import { footerHints, headerBand, inFont, paintOf } from "../../../shared/ui/bands.js";
import { pageDetail } from "../../../features/chat/chat.model.js";
import { renderChips } from "../../../features/chat/components/chips.js";
import { contextRow, pageLinks } from "../../../features/chat/components/context-row.js";
import { createClock } from "../../../shared/lib/clock/clock.js";
import { glassSurface, makeRect } from "../../../shared/ui/glass.js";
import { SIZES, TYPE, loadPokecode, pickFonts } from "../../../shared/theme/tokens.js";
import {
  DOCK_KEY,
  footerEntries,
  pieceBox,
  pieceOrigin,
  pieceWindowOrigin,
  readDock,
} from "./dock.model.js";
import { backdropEl } from "./components/backdrop.js";

const NO_VIEW = Object.freeze({ chip: null, meta: null, terminal: null, shell: null });

const PAGE_COMMANDS = Object.freeze({ usage: "pokecode.usage", progress: "pokecode.progress" });

export const DOCK_HANDLERS = Object.freeze({
  select: (chip) => run("tab.select", { id: chip.tab }),
  close: (chip) => run("tab.close", { id: chip.tab }),
  newTab: () => run("pokecode.tab-menu"),
  back: () => run("pokecode.show-chat"),
  history: () => run("pokecode.history"),
  hide: () => run("pokecode.chat"),
  page: (name) => run(PAGE_COMMANDS[name] ?? "pokecode.show-chat"),
});

async function readText(path) {
  try {
    return await readTextFile(path);
  } catch {
    return null;
  }
}

function factChip(fact, paint) {
  const { t, fonts: faces } = paint;
  const text = (color, value) =>
    inFont(div(), faces.mono)
      .flex_none()
      .text_size(TYPE.mono.chip)
      .text_color(color)
      .whitespace_nowrap()
      .child(value);
  return h_flex()
    .id(`dock-fact-${fact.id}`)
    .flex_none()
    .h(SIZES.hintChip)
    .px(5)
    .gap(4)
    .items_center()
    .rounded(SIZES.radius.hint)
    .bg(t.raise2)
    .child(text(t.t2, fact.text))
    .when(fact.added !== undefined, (el) =>
      el.child(text(t.mint, `+${fact.added}`)).child(text(t.red, `-${fact.removed}`))
    );
}

function placed(content, side) {
  const wrap = div().absolute().left(0).w_full();
  if (side === "foot") return wrap.bottom(0).child(content);
  return wrap.top(0).child(content);
}

function slice({ id, paint, geo, origin, content, side, backdrop }) {
  return div()
    .id(id)
    .relative()
    .size_full()
    .overflow_hidden()
    .child(backdrop)
    .child(
      glassSurface({
        id: `${id}-panel`,
        rect: makeRect(-origin.left, -origin.top, geo.width, geo.height),
        token: "glassChat",
        t: paint.t,
        style: paint.style,
        frame: paint.frame,
        content: content === null ? div() : placed(content, side),
      })
    );
}

function dockHead(model, paint, look) {
  const { geo } = model;
  const inner = geo.width - geo.insets.left - geo.insets.right;
  const view = { ...NO_VIEW, crumb: model.crumb };
  return v_flex()
    .w_full()
    .child(renderChips(model.chips, DOCK_HANDLERS, look, inner))
    .child(contextRow(paint, view, DOCK_HANDLERS))
    .child(
      headerBand({
        title: pageDetail(model.page, null),
        right: pageLinks(paint, model.page, DOCK_HANDLERS, view, true),
        look,
      })
    );
}

function dockFoot(model, paint, look) {
  return footerHints(footerEntries(model), look, 0)
    .child(div().flex_1())
    .children(model.facts.map((fact) => factChip(fact, paint)));
}

function dockPiece(piece, model, faces, glides, now) {
  const look = { ...model.look, fonts: faces };
  const paint = paintOf(look);
  if (paint === null) return div();
  const origin = pieceOrigin(piece, model.geo);
  const contents = {
    head: () => dockHead(model, paint, look),
    foot: () => dockFoot(model, paint, look),
  };
  const content = contents[piece]?.() ?? null;
  const backdrop = backdropEl(
    model.world,
    theme(),
    { ...pieceWindowOrigin(piece, model.geo), scope: `dock-${piece}`, now },
    pieceBox(piece, model.geo),
    glides
  );
  return slice({
    id: `dock-${piece}`,
    paint,
    geo: model.geo,
    origin,
    content,
    side: piece,
    backdrop,
  });
}

export class DockPiece {
  constructor(piece, cx) {
    this.piece = piece;
    this.faces = { pixel: null, small: null, body: null, mono: null };
    this.glides = new Map();
    this.clock = createClock();
    if (checking()) return;
    cx.spawn(async (later) => {
      await loadPokecode(readText);
      this.faces = pickFonts(fonts());
      later.notify();
    });
  }

  draw() {
    const model = readDock(shared(DOCK_KEY));
    if (model === null) return div().size_full();
    return dockPiece(this.piece, model, this.faces, this.glides, this.clock.now());
  }
}
