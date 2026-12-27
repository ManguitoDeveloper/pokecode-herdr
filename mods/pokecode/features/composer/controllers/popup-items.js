/** @import { Composer } from "../composer.js" */
import { checking } from "herdr";
import {
  currentIndex,
  popupItems,
  popupRequest,
  popupRows,
  windowOf,
} from "../components/popups/popups.js";
import { terminalCommands } from "../components/slash/slash.js";
import { CURRENT_OF } from "../composer.constants.js";
import { offers, ownCommands, ownModes } from "../composer.model.js";
import { failureOf } from "../components/popups/utils/antigravity.js";
import { harnessField } from "../../../shared/lib/sessions/claude-tabs.js";
import { replyKey } from "../utils/edits.js";
import { inTerminal } from "./draft.js";
import { reply } from "./requests.js";
import { engineChat, liveValue, scope, unreachableModes } from "./settings.js";

/** @param {Composer} composer */
export function popupContext(composer, popup) {
  const models = composer.replies.get(replyKey(popupRequest("model", scope(composer)))) ?? null;
  return {
    current: liveValue(composer, CURRENT_OF[popup.kind]),
    chat: engineChat(composer),
    cwd: composer.props.cwd,
    ...harnessField(composer.props.terminal?.harness),
    modes: ownModes(composer.props),
    models: popupItems("model", models, harnessField(composer.props.terminal?.harness)),
    model: liveValue(composer, "model"),
    unreachable: unreachableModes(composer),
    now: popup.now,
  };
}

/** @param {Composer} composer */
export function rowsOf(composer, popup) {
  return popupRows(popup.kind, popup.items, popup.nav.query, popupContext(composer, popup));
}

/** @param {Composer} composer */
function terminalSlash(composer) {
  const own = ownCommands(composer.props);
  if (own !== null) return own;
  if (composer.slashItems === null)
    composer.slashItems = terminalCommands(composer.slash.peek(composer.props.cwd));
  return composer.slashItems;
}

/** @param {Composer} composer */
export async function sourceOf(composer, kind) {
  const context = popupContext(composer, { kind, owns: false, now: Date.now() });
  if (kind === "file")
    return popupItems(kind, await composer.files.list(composer.props.cwd), context);
  if (inTerminal(composer)) return terminalSlash(composer);
  return popupItems(kind, await reply(composer, popupRequest(kind, context)), context);
}

/** @param {Composer} composer */
export function warmSlash(composer, cx) {
  const cwd = composer.props.cwd;
  if (!inTerminal(composer) || !offers(composer.props, "slash") || ownCommands(composer.props))
    return;
  if (checking() || typeof cwd !== "string" || !composer.slash.due(cwd)) return;
  cx.spawn(async (task) => {
    const changed = await composer.slash.refresh(cwd);
    if (!changed) return;
    composer.slashItems = null;
    if (composer.popup?.kind === "slash" && inTerminal(composer))
      composer.popup.items = terminalSlash(composer);
    task.notify();
  });
}

/** @param {Composer} composer */
function landOnCurrent(composer, popup) {
  if (!popup.owns) return;
  const rows = rowsOf(composer, popup);
  const index = currentIndex(rows);
  popup.nav = { ...popup.nav, index, start: windowOf(index, rows.length, 0) };
}

/** @param {Composer} composer */
function fill(composer, popup, source, cx) {
  popup.loading = true;
  cx.spawn(async (task) => {
    try {
      popup.items = popupItems(popup.kind, await source, popupContext(composer, popup));
      landOnCurrent(composer, popup);
    } catch (error) {
      popup.failed = failureOf(popup.kind, composer.props.terminal?.harness, error);
    }
    popup.loading = false;
    task.notify();
  });
}

/** @param {Composer} composer */
function refine(composer, popup, cx) {
  const req = popupRequest("model", scope(composer));
  if (composer.replies.has(replyKey(req))) return;
  cx.spawn(async (task) => {
    const answer = await reply(composer, req).catch(() => null);
    if (answer !== null) popup.items = popupItems("effort", null, popupContext(composer, popup));
    task.notify();
  });
}

/** @param {Composer} composer */
export function loadItems(composer, popup, cx) {
  const context = popupContext(composer, popup);
  const req = popupRequest(popup.kind, context);
  if (popup.kind === "file") {
    fill(composer, popup, composer.files.list(composer.props.cwd), cx);
    return;
  }
  if (popup.kind === "slash" && inTerminal(composer)) {
    popup.items = terminalSlash(composer);
    return;
  }
  if (req !== null) {
    fill(composer, popup, reply(composer, req), cx);
    return;
  }
  popup.items = popupItems(popup.kind, null, context);
  landOnCurrent(composer, popup);
  if (popup.kind === "effort") refine(composer, popup, cx);
}
