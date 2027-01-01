import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { CURSOR_SLOT, glyph } from "../../../shared/ui/bands.js";
import { MOTION, SIZES } from "../../../shared/theme/tokens.js";
import { drift } from "../../../shared/ui/pulse.js";

const ROW_H = 28;
const ROW_PAD_X = 4;
const ROW_GAP = 6;
const DISABLED = 0.5;
const CURSOR_LOOP = { from: 0, to: MOTION.cursorSteps - 1, period: MOTION.cursorMs };

function chosen(row, form) {
  if (row.kind === "option") return (form?.picks[row.q] ?? []).includes(row.o);
  return row.kind === "other" && form?.other[row.q] === true;
}

const OPTION_NUMBER = Object.freeze({
  option: (row) => row.o + 1,
  "terminal-choice": (row) => row.n ?? row.at + 1,
});

function rowName(row, state) {
  const described = row.description && !row.label.endsWith(row.description);
  const words = described ? `${row.label}. ${row.description}` : row.label;
  const marked = chosen(row, state.form) ? ", chosen" : "";
  const number = OPTION_NUMBER[row.kind]?.(row);
  const name = number === undefined ? `${words}${marked}` : `Option ${number}${marked}: ${words}`;
  if (state.sending === true) return `${name}, off: sending your answer`;
  return row.disabled === true && row.why ? `${name}, off: ${row.why}` : name;
}

function skinCursor(shown, paint) {
  const slot = div().relative().flex_none().w(CURSOR_SLOT).h(SIZES.cursor.height);
  if (!shown) return slot;
  const arrow = glyph("cursor-right", [SIZES.cursor.width, SIZES.cursor.height], paint.t.skinInk)
    .absolute()
    .left(0)
    .top(0);
  return slot.child(drift(arrow, "left", CURSOR_LOOP, { reduced: paint.reduceMotion }));
}

function pointer(el, row, state, handlers, ready) {
  const move = (cx) => {
    if (state.ask.held && state.focus?.is_focused?.() !== true) return;
    handlers.move(row.at, cx);
  };
  if (row.kind !== "terminal-choice" && !row.guarded)
    return el.on_hover((hovered, cx) => {
      if (hovered) move(cx);
    });
  return el.on_mouse_move((_event, cx) => {
    if (row.aims && handlers.aim?.aimed(row.key) === false) return;
    if (row.at !== state.index && ready()) move(cx);
  });
}

const aimable = (el, row, aim) =>
  el
    .on_window_mouse_move((event) => aim.sight(row.key, event))
    .on_mouse_down("left", () => aim.press(row.key));

export function rowShell(row, state, handlers, paint, ready) {
  const selected = row.at === state.index;
  const idle = row.disabled === true || state.sending === true;
  return h_flex()
    .id(`ask-${state.ask.id}-${row.key}`)
    .role("button")
    .accessibility_label(rowName(row, state))
    .aria_selected(selected)
    .when(selected, (el) => el.aria_active_descendant())
    .w_full()
    .flex_none()
    .min_h(ROW_H)
    .px(ROW_PAD_X)
    .gap(ROW_GAP)
    .items_center()
    .rounded(SIZES.radius.skin)
    .when(selected, (el) => el.bg(paint.t.skinWell))
    .when(idle, (el) => el.opacity(DISABLED).disabled(true))
    .when(!idle, (el) =>
      pointer(el, row, state, handlers, ready)
        .cursor_pointer()
        .hover((style) => style.bg(paint.t.skinWell))
        .when(Boolean(row.aims && handlers.aim), (shown) => aimable(shown, row, handlers.aim))
        .on_click((_event, cx) => {
          if (row.aims && handlers.aim?.unaimed(row.key)) return handlers.move(row.at, cx);
          if ((row.kind === "terminal-choice" || row.guarded) && !ready()) return;
          handlers.act(row.action, cx);
        })
    )
    .child(skinCursor(selected && state.focus?.is_focused?.() === true, paint));
}

export function choiceColumn(rows, views) {
  const wide = rows.some((row) => row.kind === "terminal-choice");
  const column = v_flex()
    .flex_none()
    .when(wide, (el) => el.w_full())
    .when(!wide, (el) => el.min_w(SIZES.skin.choiceWidth))
    .children(rows.map(views));
  return h_flex().w_full().justify_end().child(column);
}

const flow = (rows, views) =>
  h_flex()
    .w_full()
    .flex_wrap()
    .gap_x(ROW_PAD_X)
    .children(rows.map((row) => views(row).w_auto()));

const pagerLines = (rows, views) => flow(rows, views).justify_end();

export function choiceFlow(rows, views) {
  const turns = (row) => row.action?.type === "sheet";
  const pagers = rows.filter(turns);
  if (pagers.length === 0) return flow(rows, views);
  const choices = rows.filter((row) => !turns(row));
  const long = choices.filter((row) => row.ownLine);
  const lines =
    long.length === 0
      ? [pagerLines(pagers, views), flow(choices, views)]
      : [
          ...pagers.map((row) => pagerLines([row], views)),
          flow(
            choices.filter((row) => !row.ownLine),
            views
          ),
          flow(long, views),
        ];
  return v_flex().w_full().gap(ROW_PAD_X).children(lines);
}
