import {
  ANTIGRAVITY_COMMANDS,
  ANTIGRAVITY_MODES,
} from "../../../../../../shared/lib/harness/antigravity-controls.constants.js";
import { ANTIGRAVITY } from "../../../../../../shared/lib/harness/antigravity.constants.js";
import { samePrompt } from "../../../prompt.js";
import { STATES } from "../../../screen-state.js";
import {
  ANTIGRAVITY_CANCEL,
  ANTIGRAVITY_COPY,
  ANTIGRAVITY_HINT,
  ANTIGRAVITY_PLACEHOLDERS,
  ANTIGRAVITY_QUEUED,
} from "./antigravity.constants.js";
import { parseAsk } from "./utils/ask.js";
import { boxOf, busy, inShellMode, rowsOf, spins } from "./utils/box.js";
import { askBlock, menuDialog, pageDialog, trustDialog } from "./utils/dialog.js";
import { footerOf } from "./utils/footer.js";
import { pickerOf } from "./utils/picker.js";
import * as sent from "./utils/sent.js";

/** @import { Reader } from "../../reader.types.js" */

const NO_FACE = Object.freeze({ modelName: null, effort: null, mode: null });
const ELLIPSIS = "...";
const CUT_MIN = 10;

const STATE_BY_LEFT = Object.freeze({
  "": STATES.input,
  [ANTIGRAVITY_HINT]: STATES.input,
  [ANTIGRAVITY_CANCEL]: STATES.working,
  [ANTIGRAVITY_QUEUED]: STATES.working,
});

function readOf(state, extra = {}) {
  const { dialog = null, draft = null, asked = null, queued = false, prompt = null } = extra;
  const key = JSON.stringify([
    state,
    null,
    dialog?.title ?? null,
    dialog?.rows.join("\n") ?? asked,
    draft?.empty ?? null,
    queued,
  ]);
  return Object.freeze({ state, prompt, dialog, draft, limit: null, queued, key });
}

const UNREAD = readOf(STATES.unknown);

function isPlaceholder(text) {
  if (ANTIGRAVITY_PLACEHOLDERS.includes(text)) return true;
  const kept = text.endsWith(ELLIPSIS) ? text.slice(0, -ELLIPSIS.length) : "";
  return kept.length >= CUT_MIN && ANTIGRAVITY_PLACEHOLDERS.some((words) => words.startsWith(kept));
}

function draftOf(text, left) {
  if (left === "") return text === "" ? null : { empty: false, text };
  const blank = text === "" || isPlaceholder(text);
  if (blank) return { empty: true, text: "" };
  return left === ANTIGRAVITY_HINT ? null : { empty: false, text };
}

function stateOf(left, box) {
  if (left === "" && busy(box)) return STATES.working;
  return STATE_BY_LEFT[left];
}

function boxlessDialog(rows, { left }) {
  return trustDialog(rows) ?? (left === "" ? pageDialog(rows) : null);
}

function shapeOf(screen) {
  const rows = rowsOf(screen);
  const asked = askBlock(rows);
  if (asked !== null)
    return { read: readOf(STATES.ask, { asked, prompt: parseAsk(screen) }), face: null };
  if (inShellMode(rows)) return { read: readOf(STATES.shell), face: null };
  const box = boxOf(rows);
  const footer = footerOf(rows.at(-1), box?.width ?? rows.at(-1)?.length);
  if (footer === null) return { read: UNREAD, face: null };
  if (box?.below.length === 1) {
    const draft = draftOf(box.text, footer.left);
    const idleSpinner = footer.left === ANTIGRAVITY_CANCEL && !spins(box);
    if (draft === null || idleSpinner) return { read: UNREAD, face: null };
    const queued = footer.left === ANTIGRAVITY_QUEUED;
    return { read: readOf(stateOf(footer.left, box), { draft, queued }), face: footer };
  }
  const dialog = box === null ? boxlessDialog(rows, footer) : menuDialog(box.below);
  if (dialog === null) return { read: UNREAD, face: null };
  return { read: readOf(STATES.dialog, { dialog }), face: null };
}

const readScreen = (text) => shapeOf(text).read;

function faceOf(text) {
  const { face } = shapeOf(text);
  if (face === null) return NO_FACE;
  return { modelName: face.modelName, effort: face.effort, mode: face.mode };
}

export const boxEmptied = (screen) => sent.boxEmptied(readScreen(screen));

export const stillHolds = (screen, text) => sent.stillHolds(readScreen(screen), text);

export const showsQueued = (screen, text) => sent.showsQueued(readScreen(screen), screen, text);

const { sentRows, stopped, history, fresh } = sent;

/** @type {Readonly<Reader>} */
export const ANTIGRAVITY_READER = Object.freeze({
  readScreen,
  parseScreen: parseAsk,
  planFor: () => null,
  samePrompt,
  verifies: () => false,
  verifiesCursor: () => false,
  faceOf,
  footerMode: (text) => faceOf(text).mode,
  setting: null,
  boxEmptied,
  stillHolds,
  showsQueued,
  sentRows,
  stopped,
  history,
  fresh,
  pickerOf,
  commands: ANTIGRAVITY_COMMANDS,
  modes: ANTIGRAVITY_MODES,
  copy: Object.freeze({
    ...ANTIGRAVITY_COPY,
    dialog: (dialog) => `${ANTIGRAVITY.name} is showing ${dialog.title} in the terminal`,
  }),
});
