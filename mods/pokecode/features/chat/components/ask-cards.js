import { div } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { CURSOR_SLOT, glyph, inFont, paintOf } from "../../../shared/ui/bands.js";
import { mascotImage } from "../../../shared/ui/mascot/mascot.js";
import { hintsFor } from "../../../shared/utils/hints.js";
import { moveCursor } from "../../../shared/ui/menu.js";
import { MOTION, SIZES, TYPE, withAlpha } from "../../../shared/theme/tokens.js";
import { EDGE_LONG, FRAME_PAD_X, FRAME_PAD_Y } from "../../../shared/theme/window-skin.js";
import { boxLayers } from "../../../shared/ui/frames/components/box-frame.js";
import { annotationsOf, hasPreview } from "../utils/ask-notes.js";
import { headersOf, isAnswered, isPaged, pageKeyAction, pageOf } from "../utils/ask-pages.js";
import { drift } from "../../../shared/ui/pulse.js";
import { pageTabs, withNote } from "./ask-tabs.js";

export const ASK_SKINS = Object.freeze({
  permission: "working",
  question: "done",
  plan: "done",
  engine: "blocked",
  terminal: "working",
  batch: "done",
});

export const ASK_PLACEHOLDERS = Object.freeze({
  reason: "Tell Claude why (optional)",
  note: "What should change in the plan?",
  reply: "Type a reply instead",
  other: "Your own answer",
  notes: "Add notes on this choice (optional)",
});

const DESTRUCTIVE_COMMANDS = Object.freeze([
  /\brm\s+-[a-z]*[rf]/i,
  /\bgit\s+push\b.*(--force|\s-f\b)/,
  /\bgit\s+reset\s+--hard\b/,
  /\bgit\s+clean\s+-[a-z]*f/,
  /\bgit\s+branch\s+-D\b/,
  /\bdrop\s+(table|database|schema)\b/i,
  /\btruncate\s+table\b/i,
  /\b(mkfs|shred)\b|\bdd\s+if=|\bdiskutil\s+erase/,
  /\bchmod\s+-R\b/,
  /\bsudo\b/,
]);

const CARD_PAD_X = 8;
const CARD_PAD_Y = 6;
const GAP = 8;
const TIGHT = 4;
const ROW_H = 28;
const ROW_PAD_X = 4;
const ROW_GAP = 6;
const MARK = 12;
const CHIP_PAD_X = 6;
const CHIP_PAD_Y = 2;
const WELL_PAD = 8;
const COMMAND_MAX = 160;
const MUTED = 0.7;
const DISABLED = 0.5;
const CURSOR_LOOP = { from: 0, to: MOTION.cursorSteps - 1, period: MOTION.cursorMs };

export const ASK_GUARD_MS = 600;

const INPUT_STAGES = ["reason", "note", "reply"];
const GUARDED_KEYS = new Set(["enter", "project", "digit"]);
const KEY_NAMES = {
  up: "up",
  down: "down",
  enter: "enter",
  "cmd-enter": "project",
  escape: "escape",
  left: "left",
  right: "right",
  tab: "tab",
  "shift-tab": "back",
};
const DIGIT = /^[1-9]$/;
const STEPS = ["up", "down"];

const TERMINAL_LABELS = Object.freeze({ true: "Show terminal", false: "Open terminal" });

const hint = (name, keys, label) =>
  Object.freeze({ action: `local:${name}`, keys: Object.freeze(keys), label });
const MOVE_PICK = hintsFor("ask").slice(0, 2);
const SEND = hint("send", ["⏎"], "Send");
const NEXT_QUESTION = hint("page", ["tab"], "Next question");
const pagedHints = (state) => (isPaged(state.ask) ? [NEXT_QUESTION] : []);
const TAB_TO_ANSWER = hint("answer", ["tab"], "to answer");

const terminalLabel = (ask) => TERMINAL_LABELS[ask.dialog === true];

const viewKindOf = (ask) => (ask?.batch === true ? "batch" : ask?.kind);

function terminalHints(state) {
  if (state.ask.choices !== true) return [hint("terminal", ["⏎"], terminalLabel(state.ask))];
  if (state.ask.prompt?.kind === "confirm")
    return [...MOVE_PICK, hint("confirm", ["⏎"], "Confirm")];
  return [...MOVE_PICK, hint("number", ["1-9"], "Choose")];
}

function reasonHints(state) {
  if (state.ask.kind === "terminal") return [SEND, hint("back", ["esc"], "Back")];
  return [SEND, hint("deny", ["esc"], "Deny now")];
}

const HINTS_BY_VIEW = {
  permission: (state) =>
    hintsFor("ask").filter((entry) => entry.action !== "local:project" || hasAlwaysRule(state.ask)),
  question: (state) => [
    ...MOVE_PICK,
    ...pagedHints(state),
    hint("submit", ["⌘", "⏎"], "Submit"),
    hint("cancel", ["esc"], "Cancel"),
  ],
  batch: (state) => [...MOVE_PICK, ...pagedHints(state), hint("submit", ["⌘", "⏎"], "Submit")],
  plan: () => [...MOVE_PICK, hint("keep", ["esc"], "Keep planning")],
  engine: () => [...MOVE_PICK, hint("dismiss", ["esc"], "Dismiss")],
  terminal: (state) => terminalHints(state),
  reason: (state) => reasonHints(state),
  note: () => [SEND, hint("back", ["esc"], "Back")],
  reply: () => [SEND, hint("back", ["esc"], "Back")],
  readonly: () => [hint("terminal", ["⏎"], TERMINAL_LABELS.true)],
};

export const SIGN_IN_ACTION = Object.freeze({ key: "signin", label: "Sign in" });

export const TRUST_ACTION = Object.freeze({ key: "trust", label: "Open Claude here" });

export const DISMISS_ACTION = Object.freeze({ key: "dismiss", label: "Dismiss" });

export const ENGINE_ACTIONS = Object.freeze([{ key: "retry", label: "Retry" }, DISMISS_ACTION]);

const STAGE_LABELS = { reason: "Reason", note: "Note", reply: "Reply" };

const DETAIL_BY_TOOL = {
  Bash: (input) => input.command,
  Read: (input) => input.file_path,
  Write: (input) => input.file_path,
  Edit: (input) => input.file_path,
  MultiEdit: (input) => input.file_path,
  NotebookEdit: (input) => input.notebook_path,
  WebFetch: (input) => input.url,
  WebSearch: (input) => input.query,
  Glob: (input) => input.pattern,
  Grep: (input) => input.pattern,
};

const str = (value) => (typeof value === "string" ? value : null);

export function detailOf(ask) {
  if (str(ask?.detail)) return ask.detail;
  const input = ask?.input ?? {};
  return str(DETAIL_BY_TOOL[ask?.tool]?.(input)) ?? JSON.stringify(input, null, 2);
}

export function isDestructive(ask) {
  if (ask?.kind !== "permission" || ask.tool !== "Bash") return false;
  const command = str(ask.input?.command) ?? "";
  return DESTRUCTIVE_COMMANDS.some((pattern) => pattern.test(command));
}

export function skinOf(ask) {
  if (isDestructive(ask)) return ASK_SKINS.engine;
  return ASK_SKINS[viewKindOf(ask)] ?? ASK_SKINS.question;
}

export function hasAlwaysRule(ask) {
  if (ask?.suppressAlwaysAllowRule === true) return false;
  return (ask?.suggestions ?? []).some((entry) => entry.type === "addRules");
}

function questionsOf(ask) {
  if (!Array.isArray(ask?.input?.questions)) return [];
  return ask.input.questions;
}

export function questionForm(ask) {
  const questions = questionsOf(ask);
  return { picks: questions.map(() => []), other: questions.map(() => false) };
}

const formOf = (state) => state.form ?? questionForm(state.ask);

const setAt = (list, at, value) => list.map((entry, index) => (index === at ? value : entry));

export function pickOption(form, ask, q, o) {
  if (questionsOf(ask)[q]?.multiSelect !== true)
    return { picks: setAt(form.picks, q, [o]), other: setAt(form.other, q, false) };
  const held = form.picks[q] ?? [];
  const next = held.includes(o)
    ? held.filter((entry) => entry !== o)
    : [...held, o].sort((a, b) => a - b);
  return { ...form, picks: setAt(form.picks, q, next) };
}

export function pickOther(form, ask, q) {
  if (questionsOf(ask)[q]?.multiSelect !== true)
    return { picks: setAt(form.picks, q, []), other: setAt(form.other, q, true) };
  return { ...form, other: setAt(form.other, q, !form.other[q]) };
}

function otherText(state, q) {
  return (state.inputs?.other?.[q]?.value() ?? "").trim();
}

function answerParts(state, q, question) {
  const form = formOf(state);
  const labels = (form.picks[q] ?? []).map((o) => question.options?.[o]?.label).filter(Boolean);
  if (!form.other[q]) return labels;
  return [...labels, otherText(state, q)];
}

export function answersOf(state) {
  const entries = questionsOf(state.ask).map((question, q) => [
    question.question,
    answerParts(state, q, question).join(", "),
  ]);
  return Object.fromEntries(entries);
}

function submitFields(state) {
  const notes = questionsOf(state.ask).map((_question, q) => state.inputs?.notes?.[q]?.value());
  const annotations = annotationsOf(questionsOf(state.ask), formOf(state).picks, notes);
  const answers = answersOf(state);
  if (Object.keys(annotations).length === 0) return { decision: "submit", answers };
  return { decision: "submit", answers, annotations };
}

export function answersReady(state) {
  const form = formOf(state);
  return questionsOf(state.ask).every((_question, q) => isAnswered(form, q, otherText(state, q)));
}

const answer = (state, fields) => ({ type: "answer", payload: { ask: state.ask.id, ...fields } });
const stage = (name, n = null) =>
  n === null ? { type: "stage", stage: name } : { type: "stage", stage: name, n };
const SENDING = "Sending, don't answer in the terminal";
const IMMEDIATE_LABEL = "Yes";
const engine = (key) => ({ type: "engine", key });

function withMessage(state, message) {
  if (message === "") return answer(state, { decision: "deny" });
  return answer(state, { decision: "deny", message });
}

function inputValue(state, name) {
  return (state.inputs?.[name]?.value() ?? "").trim();
}

function replyAction(state) {
  const response = inputValue(state, "reply");
  if (response === "") return null;
  return answer(state, { decision: "submit", response });
}

const controlsOf = (rows) => rows.map((row) => ({ ...row, zone: "controls" }));

function permissionRows(state) {
  const always = {
    key: "always",
    label: "Allow for this project",
    action: answer(state, { decision: "always" }),
  };
  return controlsOf([
    { key: "once", label: "Allow once", action: answer(state, { decision: "once" }) },
    ...(hasAlwaysRule(state.ask) ? [always] : []),
    { key: "deny", label: "Deny", action: stage("reason") },
  ]);
}

function planRows(state) {
  const accept = {
    key: "accept",
    label: "Approve and accept edits",
    action: answer(state, { decision: "once", mode: "acceptEdits" }),
  };
  return controlsOf([
    { key: "approve", label: "Approve", action: answer(state, { decision: "once" }) },
    ...(state.mode === "acceptEdits" ? [] : [accept]),
    { key: "keep", label: "Keep planning", action: stage("note") },
  ]);
}

function engineRows(state) {
  const own =
    Array.isArray(state.ask.actions) && state.ask.actions.length > 0
      ? state.ask.actions
      : ENGINE_ACTIONS;
  return controlsOf(
    own.map((entry) => ({ key: entry.key, label: entry.label, action: engine(entry.key) }))
  );
}

const terminalAnswer = (n, text) => ({
  type: "terminal",
  payload: text === undefined ? { n } : { n, text },
});

const TEXT_STAGE = { tell: "reason", type: "reply" };
const TEXT_ROLE = { reason: "tell", reply: "type" };

const DENY_ROW = /^No\b/;

function confirmChoices(state) {
  return state.ask.prompt.options.map((option) => ({
    key: DENY_ROW.test(option.label) ? "deny" : `choice-${option.n}`,
    kind: "terminal-choice",
    n: null,
    immediate: false,
    label: option.label,
    description: "",
    action: terminalAnswer(option.n),
  }));
}

function terminalChoices(state) {
  if (state.ask.choices !== true) return [];
  if (state.ask.prompt.kind === "confirm") return confirmChoices(state);
  return state.ask.prompt.options.map((option) => ({
    key: `choice-${option.n}`,
    kind: "terminal-choice",
    n: option.n,
    immediate: option.label === IMMEDIATE_LABEL || option.role !== null,
    label: `${option.n}. ${option.label}`,
    description: option.description,
    action:
      option.role === null ? terminalAnswer(option.n) : stage(TEXT_STAGE[option.role], option.n),
  }));
}

const TERMINAL_ROW_LABELS = Object.freeze({ true: "Show terminal", false: "Answer in terminal" });

function terminalRows(state) {
  return controlsOf([
    ...terminalChoices(state),
    {
      key: "terminal",
      label: TERMINAL_ROW_LABELS[state.ask.dialog === true],
      action: engine("terminal"),
    },
  ]);
}

function terminalText(state, name) {
  const text = inputValue(state, name);
  const option = state.ask.prompt?.options.find(
    (entry) => entry.n === state.textN && entry.role === TEXT_ROLE[name]
  );
  if (option === undefined || (text === "" && name === "reply")) return null;
  return terminalAnswer(option.n, text === "" ? undefined : text);
}

const otherRowsOf = (state, question, q) => {
  if (state.ask.batch === true && hasPreview(question)) return [];
  return [
    {
      key: `other-${q}`,
      kind: "other",
      q,
      label: "Other",
      action: { type: "other", q },
      zone: "body",
    },
  ];
};

function questionBodyRows(state) {
  const q = pageOf(state);
  const question = questionsOf(state.ask)[q];
  if (question === undefined) return [];
  return [
    ...(question.options ?? []).map((option, o) => ({
      key: `option-${q}-${o}`,
      kind: "option",
      q,
      o,
      label: option.label,
      action: { type: "pick", q, o },
      zone: "body",
    })),
    ...otherRowsOf(state, question, q),
  ];
}

function batchAnswers(state) {
  const form = formOf(state);
  return questionsOf(state.ask).map((question, q) => ({
    question: question.question,
    multi: question.multiSelect === true,
    labels: (question.options ?? []).map((option) => option.label),
    picks: form.picks[q] ?? [],
    other: form.other[q] ? otherText(state, q) : null,
    ...(hasPreview(question) ? { preview: true } : {}),
  }));
}

const batchSubmit = (state) => ({ type: "terminal", payload: { batch: batchAnswers(state) } });

function batchRows(state) {
  const ready = answersReady(state);
  const submit = {
    key: "submit",
    label: "Submit",
    disabled: !ready,
    action: ready ? batchSubmit(state) : null,
  };
  return [
    ...questionBodyRows(state),
    ...controlsOf([
      submit,
      { key: "terminal", label: TERMINAL_ROW_LABELS.false, action: engine("terminal") },
    ]),
  ];
}

function readonlyRows() {
  return controlsOf([{ key: "terminal", label: TERMINAL_LABELS.true, action: engine("terminal") }]);
}

function questionRows(state) {
  const body = questionBodyRows(state);
  const ready = answersReady(state);
  const submit = {
    key: "submit",
    label: "Submit",
    disabled: !ready,
    action: ready ? answer(state, submitFields(state)) : null,
  };
  return [
    ...body,
    ...controlsOf([
      submit,
      { key: "reply", label: "Type a reply instead", action: stage("reply") },
    ]),
  ];
}

const ROWS_BY_KIND = {
  permission: permissionRows,
  question: questionRows,
  plan: planRows,
  engine: engineRows,
  terminal: terminalRows,
  batch: batchRows,
  readonly: readonlyRows,
};

export function stageOf(state) {
  if (INPUT_STAGES.includes(state.stage)) return state.stage;
  return "choose";
}

export function askRows(state) {
  if (stageOf(state) !== "choose") return [];
  const build = ROWS_BY_KIND[viewKindOf(state.ask)];
  return (build?.(state) ?? []).map((row, at) => ({ ...row, at }));
}

const PROJECT_BY_KIND = {
  permission: (state) => (hasAlwaysRule(state.ask) ? answer(state, { decision: "always" }) : null),
  question: (state) => (answersReady(state) ? answer(state, submitFields(state)) : null),
  batch: (state) => (answersReady(state) ? batchSubmit(state) : null),
};

const CANCEL_BY_KIND = {
  permission: (state) => answer(state, { decision: "deny" }),
  question: (state) => answer(state, { decision: "deny" }),
  plan: (state) => answer(state, { decision: "deny" }),
  engine: () => engine("dismiss"),
  batch: () => null,
};

function textStage(name, engineEnter, engineEscape) {
  return (state) => {
    if (state.ask.kind === "terminal")
      return { enter: terminalText(state, name), escape: stage("choose") };
    return { enter: engineEnter(state), escape: engineEscape(state) };
  };
}

const STAGE_ACTIONS = {
  choose: (state) => ({
    enter: askRows(state)[state.index]?.action ?? null,
    project: PROJECT_BY_KIND[viewKindOf(state.ask)]?.(state) ?? null,
    escape: CANCEL_BY_KIND[viewKindOf(state.ask)]?.(state) ?? null,
  }),
  reason: textStage(
    "reason",
    (state) => withMessage(state, inputValue(state, "reason")),
    (state) => withMessage(state, "")
  ),
  note: (state) => ({
    enter: withMessage(state, inputValue(state, "note")),
    escape: stage("choose"),
  }),
  reply: textStage("reply", replyAction, () => stage("choose")),
};

function armed(state) {
  if (!Number.isFinite(state.since)) return true;
  return (state.now ?? Date.now()) - state.since >= ASK_GUARD_MS;
}

function digitIndex(state, stroke) {
  return askRows(state).findIndex(
    (row) => row.kind === "terminal-choice" && row.n === Number(stroke)
  );
}

export function askKey(state, event) {
  const stroke = event.keystroke ?? event.key;
  const key = DIGIT.test(stroke) ? "digit" : KEY_NAMES[stroke];
  const where = stageOf(state);
  const idle = { index: state.index, action: null, handled: false };
  if (!state.ask || !key || state.sending === true) return idle;
  const paged = where === "choose" ? pageKeyAction(state, key, formOf(state)) : undefined;
  if (paged !== undefined) return { index: state.index, action: paged, handled: true };
  if (where === "choose" && STEPS.includes(key))
    return {
      index: moveCursor(state.index, key, askRows(state).length),
      action: null,
      handled: true,
    };
  const picked = key === "digit" ? digitIndex(state, stroke) : -1;
  if (where === "choose" && key === "digit" && picked === -1) return idle;
  if (where === "choose" && GUARDED_KEYS.has(key) && !armed(state))
    return { ...idle, handled: true };
  if (where === "choose" && key === "digit") {
    const row = askRows(state)[picked];
    return { index: picked, action: row.immediate === true ? row.action : null, handled: true };
  }
  const actions = STAGE_ACTIONS[where](state);
  if (!Object.hasOwn(actions, key)) return idle;
  return { index: state.index, action: actions[key], handled: true };
}

const ink = (paint) => paint.t.skinInk;
const muted = (paint) => paint.t.skinMuted ?? withAlpha(ink(paint), MUTED);

function pixel(value, size, paint, color = ink(paint)) {
  return inFont(div(), paint.fonts.pixel).text_size(size).text_color(color).child(value);
}

function small(value, paint, color = ink(paint)) {
  return inFont(div(), paint.fonts.small).text_size(TYPE.small.hint).text_color(color).child(value);
}

function body(value, size, paint, color = ink(paint)) {
  return inFont(div(), paint.fonts.body).text_size(size).text_color(color).child(value);
}

function mono(value, size, paint, color = ink(paint)) {
  return inFont(div(), paint.fonts.mono).text_size(size).text_color(color).child(value);
}

function chip(value, paint) {
  return h_flex()
    .flex_none()
    .items_center()
    .px(CHIP_PAD_X)
    .py(CHIP_PAD_Y)
    .rounded(SIZES.radius.skin)
    .bg(paint.t.skinWell)
    .child(pixel(value, TYPE.pixel.card, paint));
}

function boxFrame(ask, paint) {
  const { layers, room, paint: shown } = boxLayers(paint, skinOf(ask));
  return {
    layers,
    padX: [room.left + FRAME_PAD_X + CARD_PAD_X, room.right + FRAME_PAD_X + CARD_PAD_X],
    padY: [room.top + FRAME_PAD_Y + CARD_PAD_Y, room.bottom + FRAME_PAD_Y + CARD_PAD_Y],
    paint: shown,
  };
}

function skinCursor(focused, paint) {
  const slot = div().relative().flex_none().w(CURSOR_SLOT).h(SIZES.cursor.height);
  if (!focused) return slot;
  const arrow = glyph("cursor-right", [SIZES.cursor.width, SIZES.cursor.height], ink(paint))
    .absolute()
    .left(0)
    .top(0);
  return slot.child(drift(arrow, "left", CURSOR_LOOP, { reduced: paint.reduceMotion }));
}

function rowShell(row, state, handlers, paint) {
  const selected = row.at === state.index;
  const idle = row.disabled === true || state.sending === true;
  return h_flex()
    .id(`ask-${state.ask.id}-${row.key}`)
    .w_full()
    .flex_none()
    .min_h(ROW_H)
    .px(ROW_PAD_X)
    .gap(ROW_GAP)
    .items_center()
    .rounded(SIZES.radius.skin)
    .when(selected, (el) => el.bg(paint.t.skinWell))
    .when(idle, (el) => el.opacity(DISABLED))
    .when(!idle, (el) =>
      el
        .cursor_pointer()
        .hover((el) => el.bg(paint.t.skinWell))
        .on_hover((hovered, cx) => {
          if (hovered) handlers.move(row.at, cx);
        })
        .on_click((_event, cx) => {
          if (row.kind === "terminal-choice" && !armed(state)) return;
          handlers.act(row.action, cx);
        })
    )
    .child(skinCursor(selected, paint));
}

function choiceLabel(row, paint) {
  if (row.kind !== "terminal-choice") return pixel(row.label, TYPE.pixel.label, paint);
  const lines = v_flex()
    .flex_1()
    .min_w_0()
    .py(CHIP_PAD_Y)
    .child(body(row.label, TYPE.body.name, paint));
  if (!row.description || row.label.endsWith(row.description)) return lines;
  return lines.child(metaLine(row.description, paint));
}

function choiceColumn(rows, state, handlers, paint) {
  const wide = rows.some((row) => row.kind === "terminal-choice");
  const column = v_flex()
    .flex_none()
    .when(wide, (el) => el.w_full())
    .when(!wide, (el) => el.min_w(SIZES.skin.choiceWidth))
    .children(
      rows.map((row) => rowShell(row, state, handlers, paint).child(choiceLabel(row, paint)))
    );
  return h_flex().w_full().justify_end().child(column);
}

function well(lines, paint, maxHeight, id) {
  return v_flex()
    .id(id)
    .w_full()
    .max_h(maxHeight)
    .overflow_y_scrollbar()
    .p(WELL_PAD)
    .rounded(SIZES.radius.skin)
    .bg(paint.t.skinWell)
    .children(lines);
}

function monoLines(value, paint) {
  return String(value)
    .split("\n")
    .map((line) => mono(line === "" ? " " : line, TYPE.mono.code, paint));
}

const metaLine = (value, paint) => body(value, TYPE.body.meta, paint, muted(paint));

function permissionBody(state, paint) {
  const note = str(state.ask.input?.description);
  const path = str(state.ask.blockedPath);
  return [
    ...(note ? [metaLine(note, paint)] : []),
    well(monoLines(detailOf(state.ask), paint), paint, COMMAND_MAX, `ask-${state.ask.id}-well`),
    ...(path ? [mono(path, TYPE.mono.line, paint, muted(paint))] : []),
  ];
}

function planLine(line, paint) {
  const heading = /^#{1,6}\s+(.*)$/.exec(line);
  if (heading) return body(heading[1], TYPE.body.name, paint).font_semibold();
  return body(line === "" ? " " : line, TYPE.body.name, paint);
}

function planBody(state, paint) {
  const plan = str(state.ask.input?.plan) ?? "";
  return [
    well(
      plan.split("\n").map((line) => planLine(line, paint)),
      paint,
      SIZES.skin.wellMaxHeight,
      `ask-${state.ask.id}-plan`
    ),
  ];
}

function terminalDetail(state, paint) {
  const detail = str(state.ask.detail);
  if (!detail) return [];
  if (state.ask.prompt?.kind === "question")
    return [body(detail, TYPE.body.text, paint).font_semibold()];
  return [well(monoLines(detail, paint), paint, COMMAND_MAX, `ask-${state.ask.id}-well`)];
}

function flagLines(state, paint) {
  const flags = Array.isArray(state.ask.flags) ? state.ask.flags : [];
  if (flags.length === 0) return [];
  return [metaLine(flags.join(" · "), paint)];
}

function terminalBody(state, paint) {
  if (state.sending === true)
    return [...terminalDetail(state, paint), ...flagLines(state, paint), metaLine(SENDING, paint)];
  const note = str(state.note) ?? str(state.ask.text);
  return [
    ...terminalDetail(state, paint),
    ...flagLines(state, paint),
    ...(note ? [metaLine(note, paint)] : []),
  ];
}

function engineBody(state, paint) {
  const message = str(state.ask.text);
  if (!message) return [];
  return [body(message, TYPE.body.text, paint)];
}

function markShape(multi, paint) {
  if (multi)
    return {
      radius: SIZES.radius.skin / 2,
      inner: () =>
        glyph("check", [MARK - 4, MARK - 4], ink(paint))
          .absolute()
          .left(2)
          .top(2),
    };
  return {
    radius: SIZES.radius.pill,
    inner: () =>
      div()
        .absolute()
        .left(3)
        .top(3)
        .w(MARK - 8)
        .h(MARK - 8)
        .rounded(SIZES.radius.pill)
        .bg(ink(paint)),
  };
}

function mark(multi, on, paint) {
  const shape = markShape(multi, paint);
  return div()
    .relative()
    .flex_none()
    .w(MARK)
    .h(MARK)
    .rounded(shape.radius)
    .border(1)
    .border_color(ink(paint))
    .when(on, (el) => el.child(shape.inner()));
}

function optionRow(row, question, state, handlers, paint) {
  const option = question.options[row.o];
  const on = (formOf(state).picks[row.q] ?? []).includes(row.o);
  const label = v_flex()
    .flex_1()
    .min_w_0()
    .child(body(option.label, TYPE.body.name, paint))
    .when(Boolean(option.description), (el) => el.child(metaLine(option.description, paint)));
  return rowShell(row, state, handlers, paint)
    .child(mark(question.multiSelect === true, on, paint))
    .child(label);
}

function textField(input, height, paint) {
  return div()
    .flex_1()
    .min_w_0()
    .h(height)
    .px(WELL_PAD)
    .rounded(SIZES.radius.skin)
    .bg(paint.t.skinWell)
    .when(Boolean(input), (el) =>
      el.child(Input.new(input).size_full().text_size(TYPE.body.name).text_color(ink(paint)))
    );
}

function otherRow(row, question, state, handlers, paint) {
  const on = formOf(state).other[row.q] === true;
  return rowShell(row, state, handlers, paint)
    .child(mark(question.multiSelect === true, on, paint))
    .child(body(row.label, TYPE.body.name, paint))
    .when(on, (el) => el.child(textField(state.inputs?.other?.[row.q], ROW_H - TIGHT, paint)));
}

const ROW_VIEWS = { option: optionRow, other: otherRow };

function previewOf(question, q, rows, state) {
  const focused = rows[state.index];
  const at =
    focused?.kind === "option" && focused.q === q ? focused.o : (formOf(state).picks[q] ?? [])[0];
  return str(question.options?.[at]?.preview);
}

function notesField(state, q, paint) {
  return h_flex()
    .items_center()
    .gap(GAP)
    .child(small("Notes", paint, muted(paint)))
    .child(textField(state.inputs?.notes?.[q], ROW_H - TIGHT, paint));
}

function questionBlock(question, q, rows, state, handlers, paint) {
  const own = rows.filter((row) => row.zone === "body" && row.q === q);
  const preview = previewOf(question, q, rows, state);
  const head = h_flex()
    .items_center()
    .gap(GAP)
    .when(!isPaged(state.ask), (el) =>
      el.child(chip(question.header ?? `Question ${q + 1}`, paint))
    )
    .when(question.multiSelect === true, (el) => el.child(metaLine("Choose any", paint)));
  return v_flex()
    .gap(TIGHT)
    .child(head)
    .child(body(question.question, TYPE.body.text, paint).font_semibold())
    .children(own.map((row) => ROW_VIEWS[row.kind](row, question, state, handlers, paint)))
    .when(Boolean(preview), (el) =>
      el.child(
        well(monoLines(preview, paint), paint, COMMAND_MAX, `ask-${state.ask.id}-preview-${q}`)
      )
    )
    .when(hasPreview(question) && state.ask.kind === "question", (el) =>
      el.child(notesField(state, q, paint))
    );
}

function tabsProps(state, q, handlers) {
  const form = formOf(state);
  return {
    headers: headersOf(state.ask),
    answered: questionsOf(state.ask).map((_question, at) =>
      isAnswered(form, at, otherText(state, at))
    ),
    page: q,
    press: (to, cx) => handlers.act({ type: "page", to }, cx),
  };
}

function questionBody(state, paint, handlers) {
  const rows = askRows(state);
  const q = pageOf(state);
  const question = questionsOf(state.ask)[q];
  if (question === undefined) return [];
  const tabs = isPaged(state.ask) ? pageTabs(tabsProps(state, q, handlers), paint) : [];
  return [
    ...tabs,
    v_flex()
      .id(`ask-${state.ask.id}-questions`)
      .w_full()
      .max_h(SIZES.skin.wellMaxHeight)
      .overflow_y_scrollbar()
      .gap(GAP)
      .child(questionBlock(question, q, rows, state, handlers, paint)),
  ];
}

function readonlyQuestion(question, q, paint) {
  return v_flex()
    .gap(TIGHT)
    .when(question.multiSelect, (el) => el.child(metaLine("Choose any", paint)))
    .child(body(question.question, TYPE.body.text, paint).font_semibold())
    .children(
      question.options.map((option, o) =>
        body(`• ${option.label}`, TYPE.body.name, paint).id(`ask-option-${q}-${o}`)
      )
    );
}

function readonlyBody(state, paint) {
  const questions = questionsOf(state.ask);
  return [
    v_flex()
      .id(`ask-${state.ask.id}-questions`)
      .w_full()
      .max_h(SIZES.skin.wellMaxHeight)
      .overflow_y_scrollbar()
      .gap(GAP)
      .children(questions.map((question, q) => readonlyQuestion(question, q, paint))),
    small(state.ask.text, paint, muted(paint)),
  ];
}

const BODY_BY_KIND = {
  readonly: readonlyBody,
  permission: permissionBody,
  question: questionBody,
  plan: planBody,
  engine: engineBody,
  terminal: terminalBody,
  batch: withNote(questionBody),
};

function header(state, paint) {
  const { ask } = state;
  return h_flex()
    .w_full()
    .items_center()
    .gap(GAP)
    .child(mascotImage(state.mascot, "small").flex_none())
    .child(
      pixel(ask.title ?? "", TYPE.pixel.label, paint)
        .flex_1()
        .min_w_0()
    )
    .when(isDestructive(ask), (el) => el.child(chip("Destructive", paint)))
    .when(state.sending === true, (el) =>
      el.child(pixel("Sending…", TYPE.pixel.card, paint, muted(paint)))
    )
    .when((state.total ?? 1) > 1, (el) =>
      el.child(chip(`${state.at ?? 1} of ${state.total}`, paint))
    );
}

function stageField(state, handlers, paint) {
  const where = stageOf(state);
  const send = STAGE_ACTIONS[where](state).enter;
  const blocked = state.sending === true || send === null;
  const button = h_flex()
    .id(`ask-${state.ask.id}-send`)
    .flex_none()
    .items_center()
    .h(ROW_H)
    .px(WELL_PAD)
    .rounded(SIZES.radius.skin)
    .border(1)
    .border_color(ink(paint))
    .when(blocked, (el) => el.opacity(DISABLED))
    .when(!blocked, (el) => el.cursor_pointer().on_click((_event, cx) => handlers.act(send, cx)))
    .child(pixel("Send", TYPE.pixel.label, paint));
  return [
    pixel(STAGE_LABELS[where], TYPE.pixel.card, paint, muted(paint)),
    h_flex()
      .w_full()
      .items_center()
      .gap(GAP)
      .child(textField(state.inputs?.[where], ROW_H, paint))
      .child(button),
  ];
}

function controls(state, handlers, paint) {
  if (stageOf(state) !== "choose") return stageField(state, handlers, paint);
  const rows = askRows(state).filter((row) => row.zone === "controls");
  if (rows.length === 0) return [];
  return [choiceColumn(rows, state, handlers, paint)];
}

function hintChip(entry, paint) {
  const keys = mono(entry.keys.join(""), TYPE.mono.chip, paint).whitespace_nowrap();
  const box = h_flex()
    .flex_none()
    .items_center()
    .h(SIZES.hintChip)
    .min_w(SIZES.hintChip)
    .px(CHIP_PAD_Y * 2)
    .rounded(SIZES.radius.hint)
    .bg(paint.t.skinWell)
    .child(keys);
  return h_flex()
    .flex_none()
    .items_center()
    .gap(CHIP_PAD_X)
    .child(box)
    .child(small(entry.label, paint, muted(paint)).whitespace_nowrap());
}

function hintStrip(state, paint) {
  const where = stageOf(state);
  const entries =
    state.deferred === true
      ? [TAB_TO_ANSWER]
      : HINTS_BY_VIEW[where === "choose" ? viewKindOf(state.ask) : where](state);
  return h_flex()
    .w_full()
    .flex_wrap()
    .gap_x(GAP * 2)
    .gap_y(TIGHT)
    .children(entries.map((entry) => hintChip(entry, paint)));
}

function onKey(state, handlers) {
  return (event, cx) => {
    const next = askKey(state, event);
    if (!next.handled) return;
    cx.stop_propagation();
    if (next.action) handlers.act(next.action, cx);
    if (next.index !== state.index) handlers.move(next.index, cx);
  };
}

export function renderAsk(state, handlers) {
  const base = paintOf(state.look);
  const make = BODY_BY_KIND[viewKindOf(state.ask)];
  if (!base || !make) return div();
  const box = boxFrame(state.ask, base);
  const { paint } = box;
  const content = v_flex()
    .relative()
    .w_full()
    .pl(box.padX[0])
    .pr(box.padX[1])
    .pt(box.padY[0])
    .pb(box.padY[1])
    .gap(GAP)
    .child(header(state, paint))
    .children(make(state, paint, handlers))
    .children(controls(state, handlers, paint))
    .child(hintStrip(state, paint));
  return div()
    .id(`ask-${state.ask.id}`)
    .relative()
    .w_full()
    .max_h(EDGE_LONG)
    .when(Boolean(state.focus), (el) => el.track_focus(state.focus))
    .on_key_down(onKey(state, handlers))
    .children(box.layers)
    .child(content);
}
