import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { paintOf } from "../../../shared/ui/bands.js";
import { hintsFor } from "../../../shared/utils/hints.js";
import { moveCursor } from "../../../shared/ui/menu.js";
import { SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { EDGE_LONG, FRAME_PAD_X, FRAME_PAD_Y } from "../../../shared/theme/window-skin.js";
import { boxLayers } from "../../../shared/ui/frames/components/box-frame.js";
import { annotationsOf, hasPreview } from "../utils/ask-notes.js";
import { isAnswered, isPaged, pageKeyAction, pageOf } from "../utils/ask-pages.js";
import { leaves, withLeaveHint } from "../utils/ask-leave.js";
import { isTiny, warningsOf } from "../utils/held-doc.js";
import { scrollBody, scrollKey } from "./ask-body.js";
import { choiceColumn, choiceFlow, rowShell } from "./ask-row.js";
import { cardHead } from "./card-head.js";
import { smallBody, smallRows } from "./small-card.js";
import { withNote } from "./ask-tabs.js";
import {
  CHIP_PAD_X,
  CHIP_PAD_Y,
  COMMAND_MAX,
  GAP,
  ROW_H,
  TIGHT,
  WELL_PAD,
  body,
  ink,
  metaLine,
  mono,
  monoLines,
  muted,
  pixel,
  small,
  textField,
  well,
} from "./ask-text.js";
import { questionBlock } from "./question-block.js";
import { heldBody, heldClaims, heldRows, pageKey, refuseLabel } from "./held-card.js";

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
const HELD_PAD_Y = 4;
const HELD_GAP = 6;
const DISABLED = 0.5;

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

function viewKindOf(ask) {
  if (ask?.held && ask.kind !== "question") return "held";
  return ask?.batch === true ? "batch" : ask?.kind;
}

function terminalHints(state) {
  if (state.ask.choices !== true) return [hint("terminal", ["⏎"], terminalLabel(state.ask))];
  if (state.ask.prompt?.kind === "confirm")
    return [...MOVE_PICK, hint("confirm", ["⏎"], "Confirm")];
  return [...MOVE_PICK, hint("number", ["1-9"], "Choose")];
}

function reasonHints(state) {
  if (state.ask.kind === "terminal") return [SEND, hint("back", ["esc"], "Back")];
  return [SEND, hint("deny", ["esc"], state.ask.held ? refuseLabel(state.ask) : "Deny")];
}

const HINTS_BY_VIEW = {
  permission: (state) =>
    hintsFor("ask").filter((entry) => entry.action !== "local:project" || hasAlwaysRule(state.ask)),
  question: (state) => [
    ...MOVE_PICK,
    ...pagedHints(state),
    hint("submit", ["⌘", "⏎"], "Submit"),
    hint("cancel", ["esc"], "Deny"),
  ],
  batch: (state) => [...MOVE_PICK, ...pagedHints(state), hint("submit", ["⌘", "⏎"], "Submit")],
  plan: () => [...MOVE_PICK, hint("keep", ["esc"], "Keep planning")],
  engine: () => [...MOVE_PICK, hint("dismiss", ["esc"], "Dismiss")],
  terminal: (state) => terminalHints(state),
  reason: (state) => reasonHints(state),
  note: () => [SEND, hint("back", ["esc"], "Back")],
  reply: () => [SEND, hint("back", ["esc"], "Back")],
  readonly: () => [hint("terminal", ["⏎"], TERMINAL_LABELS.true)],
  held: (state) => [...MOVE_PICK, hint("deny", ["esc"], refuseLabel(state.ask))],
};

const DISMISS_ACTION = Object.freeze({ key: "dismiss", label: "Dismiss" });

const ENGINE_ACTIONS = Object.freeze([{ key: "retry", label: "Retry" }, DISMISS_ACTION]);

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
  if (ask?.suppressAlwaysAllowRule === true || ask?.cut === true) return false;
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

const isHollow = (ask) => ask.cut === true && Object.keys(ask.input ?? {}).length === 0;

function cutLines(state, paint) {
  if (state.ask.cut !== true) return [];
  const note = state.ask.kind === "permission" ? CUT_PERMISSION : CUT_REQUEST;
  return [metaLine(note, paint)];
}

export function answersReady(state) {
  const form = formOf(state);
  return questionsOf(state.ask).every((_question, q) => isAnswered(form, q, otherText(state, q)));
}

const answer = (state, fields) => ({ type: "answer", payload: { ask: state.ask.id, ...fields } });
const stage = (name, n = null) =>
  n === null ? { type: "stage", stage: name } : { type: "stage", stage: name, n };
const SENDING = "Sending, don't answer in the terminal";
const CUT_REQUEST = "This request is incomplete: part of it is too long to show.";
const CUT_PERMISSION =
  "This request is incomplete: part of it is too long to show, so Allow is off.";
const IMMEDIATE_LABEL = "Yes";
const OFF_CUT = "the request is incomplete";
const OFF_UNANSWERED = "answer every question first";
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
  const locked = state.ask.cut === true;
  return controlsOf([
    {
      key: "once",
      label: "Allow once",
      why: OFF_CUT,
      disabled: locked,
      action: locked ? null : answer(state, { decision: "once" }),
    },
    ...(hasAlwaysRule(state.ask) ? [always] : []),
    { key: "deny", label: "Deny", action: stage("reason") },
  ]);
}

function planRows(state) {
  const locked = state.ask.cut === true;
  const approval = (key, label, extra = {}) => ({
    key,
    label,
    why: OFF_CUT,
    disabled: locked,
    action: locked ? null : answer(state, { decision: "once", ...extra }),
  });
  const accept = approval("accept", "Approve and accept edits", { mode: "acceptEdits" });
  return controlsOf([
    approval("approve", "Approve"),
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
    own.map(({ key, label, disabled = false }) => ({
      key,
      label,
      disabled,
      action: disabled ? null : engine(key),
    }))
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
      description: option.description,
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
    why: OFF_UNANSWERED,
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

const lastQuestionRow = (state) =>
  state.ask.held
    ? { key: "terminal", label: TERMINAL_LABELS.true, action: engine("terminal") }
    : { key: "reply", label: "Type a reply instead", action: stage("reply") };

function questionRows(state) {
  const body = questionBodyRows(state);
  const ready = !isHollow(state.ask) && answersReady(state);
  const submit = {
    key: "submit",
    label: "Submit",
    why: isHollow(state.ask) ? OFF_CUT : OFF_UNANSWERED,
    disabled: !ready,
    action: ready ? answer(state, submitFields(state)) : null,
  };
  return [...body, ...controlsOf([submit, lastQuestionRow(state)])];
}

const ROWS_BY_KIND = {
  permission: permissionRows,
  question: questionRows,
  plan: planRows,
  engine: engineRows,
  terminal: terminalRows,
  batch: batchRows,
  readonly: readonlyRows,
  held: (state) => controlsOf(heldRows(state)),
};

export function stageOf(state) {
  if (INPUT_STAGES.includes(state.stage)) return state.stage;
  return "choose";
}

export function askRows(state) {
  if (stageOf(state) !== "choose") return [];
  const build = isTiny(state) ? smallRows : ROWS_BY_KIND[viewKindOf(state.ask)];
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
  held: (state) => answer(state, { decision: "deny" }),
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
    project: isTiny(state) ? null : (PROJECT_BY_KIND[viewKindOf(state.ask)]?.(state) ?? null),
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
  if (state.ask && leaves(state, key)) return { ...idle, leave: true, handled: true };
  if (!state.ask || !key || state.sending === true) return idle;
  const shown = where === "choose" && !isTiny(state);
  const paged = shown ? pageKeyAction(state, key, formOf(state)) : undefined;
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

function boxFrame(ask, paint) {
  const { layers, room, paint: shown } = boxLayers(paint, skinOf(ask));
  const padY = ask.held ? HELD_PAD_Y : CARD_PAD_Y;
  return {
    layers,
    padX: [room.left + FRAME_PAD_X + CARD_PAD_X, room.right + FRAME_PAD_X + CARD_PAD_X],
    padY: [room.top + FRAME_PAD_Y + padY, room.bottom + FRAME_PAD_Y + padY],
    paint: shown,
  };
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

const shell = (row, state, handlers, paint) =>
  rowShell(row, state, handlers, paint, () => armed(state));

function questionBody(state, paint, handlers) {
  return questionBlock({
    state,
    paint,
    handlers,
    rows: askRows(state),
    questions: questionsOf(state.ask),
    form: formOf(state),
    answered: () =>
      questionsOf(state.ask).map((_question, q) =>
        isAnswered(formOf(state), q, otherText(state, q))
      ),
    shell: (row) => shell(row, state, handlers, paint),
  });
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
  question: withNote(questionBody),
  plan: planBody,
  engine: engineBody,
  terminal: terminalBody,
  batch: withNote(questionBody),
  held: withNote(heldBody),
};

function stageField(state, handlers, paint) {
  const where = stageOf(state);
  const send = STAGE_ACTIONS[where](state).enter;
  const blocked = state.sending === true || send === null;
  const button = h_flex()
    .id(`ask-${state.ask.id}-send`)
    .role("button")
    .accessibility_label("Send")
    .flex_none()
    .items_center()
    .h(ROW_H)
    .px(WELL_PAD)
    .rounded(SIZES.radius.skin)
    .border(1)
    .border_color(ink(paint))
    .when(blocked, (el) => el.opacity(DISABLED).disabled(true))
    .when(!blocked, (el) => el.cursor_pointer().on_click((_event, cx) => handlers.act(send, cx)))
    .child(pixel("Send", TYPE.pixel.label, paint));
  return [
    pixel(STAGE_LABELS[where], TYPE.pixel.card, paint, muted(paint)),
    h_flex()
      .w_full()
      .items_center()
      .gap(GAP)
      .child(textField(state.inputs?.[where], ROW_H, paint, STAGE_LABELS[where]))
      .child(button),
  ];
}

function controls(state, handlers, paint) {
  if (stageOf(state) !== "choose") return stageField(state, handlers, paint);
  const rows = askRows(state).filter((row) => row.zone === "controls");
  if (rows.length === 0) return [];
  const view = (row) => shell(row, state, handlers, paint).child(choiceLabel(row, paint));
  const lay = state.ask.held ? choiceFlow : choiceColumn;
  return [lay(rows, view)];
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
  const choosing = where === "choose";
  const entries =
    state.deferred === true
      ? [TAB_TO_ANSWER]
      : withLeaveHint(
          HINTS_BY_VIEW[choosing ? viewKindOf(state.ask) : where](state),
          state,
          choosing
        );
  return h_flex()
    .w_full()
    .flex_wrap()
    .gap_x(GAP * 2)
    .gap_y(TIGHT)
    .children(entries.map((entry) => hintChip(entry, paint)));
}

function onKey(state, handlers) {
  return (event, cx) => {
    if (scrollKey(state, event.keystroke ?? event.key, cx)) return;
    const next = askKey(state, event);
    if (!next.handled) return;
    cx.stop_propagation();
    if (next.leave) handlers.leave?.(cx);
    if (next.action) handlers.act(next.action, cx);
    if (next.index !== state.index) handlers.move(next.index, cx);
  };
}

function cardName(state) {
  const { ask, at = 1, total = 1 } = state;
  const alerts = [...(isDestructive(ask) ? ["Destructive"] : []), ...warningsOf(ask)];
  return [ask.title ?? "", ...alerts, `${at} of ${total}`].join(", ");
}

function cardRoot(state, handlers) {
  return v_flex()
    .id(`ask-${state.ask.id}`)
    .role("alert_dialog")
    .accessibility_label(cardName(state))
    .relative()
    .w_full()
    .min_h_0()
    .max_h(EDGE_LONG)
    .when(Boolean(state.focus), (el) => el.track_focus(state.focus))
    .on_key_down(onKey(state, handlers))
    .on_mouse_down("left", (_event, cx) => handlers.touch?.(cx));
}

export function renderAsk(state, handlers) {
  const base = paintOf(state.look);
  const view = viewKindOf(state.ask);
  const make = BODY_BY_KIND[view];
  if (!base || !make) return div();
  const box = boxFrame(state.ask, base);
  const { paint } = box;
  if (isTiny(state))
    return cardRoot(state, handlers).child(
      smallBody(state, paint, { rows: askRows(state), handlers, ready: () => armed(state) })
    );
  const measured = view === "held" && handlers.room !== undefined;
  const gap = state.ask.held ? HELD_GAP : GAP;
  const scrolled = scrollBody(state, {
    rows: [
      ...cutLines(state, paint),
      ...make(state, paint, handlers),
      ...(state.ask.held ? heldClaims(state, paint) : []),
    ],
    gap,
    report: measured ? { key: pageKey(state), run: handlers.room } : undefined,
    scroll: view === "held" ? state.scroll : undefined,
  });
  const fixed = v_flex()
    .w_full()
    .flex_none()
    .gap(gap)
    .children(controls(state, handlers, paint))
    .child(hintStrip(state, paint));
  const content = v_flex()
    .relative()
    .w_full()
    .min_h_0()
    .pl(box.padX[0])
    .pr(box.padX[1])
    .pt(box.padY[0])
    .pb(box.padY[1])
    .gap(gap)
    .child(cardHead(state, paint, isDestructive(state.ask)))
    .child(scrolled)
    .child(fixed);
  return cardRoot(state, handlers).children(box.layers).child(content);
}
