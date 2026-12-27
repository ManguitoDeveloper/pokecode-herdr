import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { pulsing } from "../../shared/ui/pulse.js";
import { typed } from "./chrome.js";
import { LOADING_PULSE } from "./theme.js";
import { homeRelative } from "./viewerkit.js";

const CARD_PAD = 10;
const MIN_WIDTH = 120;
const UNAVAILABLE_NOTES = {
  "no-chrome": "Diagrams need Google Chrome to draw here",
  library: "Diagram library is damaged",
};

function note(line, text, { pulse = false } = {}) {
  return { key: `n${line}`, kind: "diagramnote", text, pulse };
}

function firstLine(text) {
  return String(text ?? "").split("\n")[0];
}

function readyRows(line, state, code) {
  const { w, h, path, sourceOpen } = state;
  const head = [
    {
      key: `d${line}`,
      kind: "diagram",
      state: { w, h, path },
      action: { type: "diagramOpen", line },
    },
    {
      key: `s${line}`,
      kind: "diagramfoot",
      open: sourceOpen,
      action: { type: "diagramSource", line },
    },
  ];
  if (!sourceOpen) return head;
  return [...head, ...code];
}

const ROWS_BY_STATUS = {
  ready: readyRows,
  drawing: (line, _state, code) => [...code, note(line, "Drawing diagram…", { pulse: true })],
  error: (line, state, code) => [
    ...code,
    note(line, `Couldn't draw this diagram: ${firstLine(state.error)}`),
  ],
  unavailable: (line, state, code) => [...code, note(line, UNAVAILABLE_NOTES[state.reason])],
};

export function diagramRows(segment, state, code) {
  return ROWS_BY_STATUS[state.status](segment.line, state, code).map((row) => ({
    ...row,
    diagram: segment.line,
  }));
}

/** @public */
export function diagramSize(state, room) {
  const width = Math.max(1, Math.min(state.w, Math.max(MIN_WIDTH, room) - CARD_PAD * 2));
  return { width: Math.round(width), height: Math.max(1, Math.round((state.h * width) / state.w)) };
}

function pictureView(row, tokens, _fonts, env) {
  const size = diagramSize(row.state, env.room);
  return h_flex()
    .py(6)
    .child(
      div()
        .px(CARD_PAD)
        .py(CARD_PAD)
        .rounded(10)
        .bg(tokens.readingWell)
        .cursor_pointer()
        .child(image(homeRelative(row.state.path)).w(size.width).h(size.height))
    );
}

function footView(row, tokens, fonts) {
  let label = "Show source";
  if (row.open) label = "Hide source";
  return typed(div(), fonts.body, 12, tokens.blue).cursor_pointer().py(4).child(label);
}

function noteView(row, tokens, fonts, env) {
  const text = typed(div(), fonts.mono, 12, tokens.readingT3).py(6).child(row.text);
  if (!row.pulse || env.calm) return text;
  return pulsing(text, LOADING_PULSE);
}

export const DIAGRAM_VIEWS = {
  diagram: pictureView,
  diagramfoot: footView,
  diagramnote: noteView,
};
