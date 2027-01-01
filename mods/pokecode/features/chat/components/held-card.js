import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { inFont } from "../../../shared/ui/bands.js";
import { SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { HELD_COPY, HELD_SHEET_LINES } from "../utils/held-copy.js";
import { fitsRoom, heldSheet, isTiny, warningsOf } from "../utils/held-doc.js";

const WELL_PAD = 8;
const CLAIM_LINE = "16px";
const CHOICES_BY_KIND = Object.freeze({
  permission: {
    allow: "once",
    label: HELD_COPY.allow,
    refuse: HELD_COPY.refuse,
    stage: "reason",
  },
  plan: {
    allow: "approve",
    label: HELD_COPY.approve,
    refuse: HELD_COPY.keepPlanning,
    stage: "note",
  },
});

const sizeOf = (state) => state.room?.rows ?? HELD_SHEET_LINES;

const sheetOf = (state) => heldSheet(state.ask, state.sheet, sizeOf(state));

export const pageKey = (state) =>
  `${state.turn}.${state.sheet ?? 0}.${sizeOf(state)}.${state.room?.gen ?? 0}`;

function shownTo(state, sheet) {
  const seen = state.seen ?? 0;
  if (!fitsRoom(state.room, pageKey(state)) || sheet.from - 1 > seen) return seen;
  return Math.max(seen, sheet.to);
}

export function readAll(state) {
  if (isTiny(state)) return false;
  const sheet = sheetOf(state);
  return fitsRoom(state.room, pageKey(state)) && shownTo(state, sheet) >= sheet.total;
}

export const refuseLabel = (ask) => CHOICES_BY_KIND[ask.kind].refuse;

function pagerRows(state) {
  const sheet = sheetOf(state);
  if (!sheet.paged) return [];
  const first = sheet.from === 1;
  const last = sheet.to === sheet.total;
  const back = Math.max(0, sheet.from - 1 - sizeOf(state));
  const pager = (key, label, offset, index = 0) => ({
    key,
    label,
    guarded: true,
    action: { type: "sheet", to: { sheet: offset, seen: shownTo(state, sheet), index } },
  });
  const rows = [];
  if (!last) rows.push(pager("more", HELD_COPY.more(sheet.total - sheet.to), sheet.to));
  if (last && !first) rows.push(pager("restart", HELD_COPY.restart, 0));
  if (!first && !(last && back === 0))
    rows.push(pager("previous", HELD_COPY.previous, back, back > 0 ? 1 : 0));
  return rows;
}

function allowRow(state, key, label, fields) {
  const cut = state.ask.cut === true;
  const open = !cut && readAll(state);
  const unread = open ? undefined : HELD_COPY.unread;
  const payload = { ask: state.ask.id, decision: "once", ...fields };
  return {
    key,
    label,
    guarded: true,
    aims: true,
    why: cut ? "the request is incomplete" : unread,
    disabled: !open,
    action: open ? { type: "answer", payload } : null,
  };
}

export function heldRows(state) {
  const choice = CHOICES_BY_KIND[state.ask.kind];
  const edits = state.ask.modes?.includes("acceptEdits") === true;
  return [
    ...pagerRows(state),
    allowRow(state, choice.allow, choice.label, {}),
    { key: "deny", label: choice.refuse, action: { type: "stage", stage: choice.stage } },
    { key: "terminal", label: HELD_COPY.terminal, action: { type: "engine", key: "terminal" } },
    ...(edits
      ? [{ ...allowRow(state, "accept", HELD_COPY.accept, { mode: "acceptEdits" }), ownLine: true }]
      : []),
  ];
}

const line = (value, font, size, color) =>
  inFont(div(), font).text_size(size).text_color(color).child(value);

const named = (el, id, role, name) => el.id(id).role(role).accessibility_label(name);

export function heldPosition(state) {
  if (!state.ask.held || state.ask.kind === "question") return null;
  const sheet = sheetOf(state);
  if (!sheet.paged) return null;
  const position = HELD_COPY.position(sheet.from, sheet.to, sheet.total);
  const below = sheet.to < sheet.total && (state.seen ?? 0) < sheet.total;
  return below && state.ask.cut !== true ? HELD_COPY.unreadPage(position) : position;
}

export function heldBody(state, paint) {
  const sheet = sheetOf(state);
  const ink = paint.t.skinInk;
  const id = `ask-${state.ask.id}`;
  const pad = sheet.paged ? sizeOf(state) - sheet.rows.length : 0;
  const rows = [...sheet.rows, ...Array(pad).fill("")];
  return [
    named(v_flex(), `${id}-held`, "group", `Request: ${sheet.rows.join("\n")}`)
      .w_full()
      .p(WELL_PAD)
      .rounded(SIZES.radius.skin)
      .bg(paint.t.skinWell)
      .children(
        rows.map((row) => line(row === "" ? " " : row, paint.fonts.mono, TYPE.mono.code, ink))
      ),
    ...warningsOf(state.ask).map((text, at) =>
      named(
        line(text, paint.fonts.body, TYPE.body.name, ink).font_semibold(),
        `${id}-warning-${at}`,
        "note",
        text
      )
    ),
  ];
}

export function heldClaims(state, paint) {
  const { claims, matched, folder } = state.ask.held;
  const color = paint.t.skinMuted ?? paint.t.skinInk;
  const lines = [claims, matched, folder]
    .filter(Boolean)
    .map((text) => line(text, paint.fonts.body, TYPE.body.meta, color).line_height(CLAIM_LINE));
  return [v_flex().w_full().flex_none().children(lines)];
}
