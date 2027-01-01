/** @import { Composer } from "../composer.js" */
import { checking } from "herdr";
import { SwitchStopped, UnreachableMode } from "../../terminal/controllers/mode.js";
import { harnessField } from "../../../shared/lib/sessions/claude-tabs.js";
import { popupRequest } from "../components/popups/popups.js";
import { DEFAULT_MODEL, SETTING_NOTES, SETTING_OF, VALUE_OF } from "../composer.constants.js";
import { modeLabel, modelLabel, offers } from "../composer.model.js";
import { changeKey, messageOf, replyKey } from "../utils/edits.js";
import { inTerminal, refuse } from "./draft.js";
import { reply, request } from "./requests.js";

/** @param {Composer} composer */
export function engineChat(composer) {
  return inTerminal(composer) ? null : composer.props.chat;
}

/** @param {Composer} composer */
export function scope(composer) {
  return {
    chat: engineChat(composer),
    cwd: composer.props.cwd,
    ...harnessField(composer.props.terminal?.harness),
  };
}

/** @param {Composer} composer */
export function busy(composer, field) {
  return composer.changing.has(changeKey(composer.props.chat, field));
}

/** @param {Composer} composer */
function metaAt(composer, chat, field, fallback) {
  if (chat !== composer.props.chat) return fallback;
  return composer.props.meta?.[field] ?? null;
}

/** @param {Composer} composer */
function shownEntry(composer, field) {
  const entry = composer.shown.get(composer.props.chat)?.[field];
  if (entry === undefined || entry.from !== (composer.props.meta?.[field] ?? null)) return null;
  return entry;
}

/** @param {Composer} composer */
export function shownValue(composer, field) {
  return shownEntry(composer, field)?.label ?? null;
}

/** @param {Composer} composer */
export function liveValue(composer, field) {
  return shownEntry(composer, field)?.value ?? composer.props.meta?.[field] ?? null;
}

/** @param {Composer} composer */
export function unreachableModes(composer) {
  const current = liveValue(composer, "mode");
  return [...(composer.unreachable.get(composer.props.terminal?.address) ?? [])].filter(
    (mode) => mode !== current
  );
}

/** @param {Composer} composer */
function markUnreachable(composer, address, mode) {
  composer.unreachable.set(address, new Set([...(composer.unreachable.get(address) ?? []), mode]));
}

/** @param {Composer} composer */
export function forgetUnreachable(composer) {
  const terminal = composer.props.terminal;
  if (!terminal) return;
  const session = terminal.session ?? null;
  if (
    composer.sessions.has(terminal.address) &&
    composer.sessions.get(terminal.address) !== session
  )
    composer.unreachable.delete(terminal.address);
  composer.sessions.set(terminal.address, session);
  composer.unreachable.get(terminal.address)?.delete(composer.props.meta?.mode);
}

/** @param {Composer} composer */
function stoppedEntry(composer, error, chat, field, from) {
  if (!(error instanceof SwitchStopped) || error.observed === null) return undefined;
  return {
    label: modeLabel(error.observed),
    value: error.observed,
    from: metaAt(composer, chat, field, from),
  };
}

/** @param {Composer} composer */
function report(composer, error, chat, address) {
  if (error instanceof UnreachableMode) markUnreachable(composer, address, error.mode);
  if (error instanceof SwitchStopped) {
    composer.stops.set(chat, { text: error.notice, warn: error.warn });
    return;
  }
  refuse(composer, chat, messageOf(error));
}

/** @param {Composer} composer */
export function change(composer, req, label, cx) {
  const field = SETTING_OF[req.op];
  const chat = composer.props.chat;
  const key = changeKey(chat, field);
  if (composer.changing.has(key)) return;
  const address = composer.props.terminal?.address;
  const terminal = inTerminal(composer);
  const from = composer.props.meta?.[field] ?? null;
  const value = req.args[VALUE_OF[field]];
  const confirmed = () =>
    composer.shown.set(chat, { ...composer.shown.get(chat), [field]: { label, value, from } });
  if (!terminal) confirmed();
  composer.error = null;
  composer.notice = null;
  composer.stops.delete(chat);
  composer.changing.add(key);
  cx.spawn(async (task) => {
    let queued = false;
    const note = (text) => {
      if (composer.props.chat !== chat) return;
      composer.notice = text;
      task.notify();
    };
    try {
      const outcome = await request(composer, req, note);
      queued = outcome?.state === "queued";
      if (queued) note(SETTING_NOTES.queued);
      if (terminal && !queued) confirmed();
      if (field === "mode") composer.unreachable.get(address)?.delete(value);
    } catch (error) {
      composer.shown.set(chat, {
        ...composer.shown.get(chat),
        [field]: stoppedEntry(composer, error, chat, field, from),
      });
      report(composer, error, chat, address);
    }
    composer.changing.delete(key);
    if (!queued) composer.notice = null;
    task.notify();
  });
}

/** @param {Composer} composer */
export function warmModels(composer, cx) {
  if (!offers(composer.props, "model")) return;
  if (checking() || !composer.props.meta?.model || composer.props.terminal?.reason) return;
  const req = popupRequest("model", scope(composer));
  const key = replyKey(req);
  if (composer.replies.has(key) || composer.warmed.has(key)) return;
  composer.warmed.add(key);
  cx.spawn(async (task) => {
    await reply(composer, req).catch(() => null);
    task.notify();
  });
}

/** @param {Composer} composer */
export function forgetStale(composer) {
  const entry = composer.shown.get(composer.props.chat);
  if (entry === undefined) return;
  const live = Object.fromEntries(
    Object.entries(entry).filter(
      ([field, shown]) =>
        shown !== undefined && shown.from === (composer.props.meta?.[field] ?? null)
    )
  );
  composer.shown.set(composer.props.chat, live);
}

/** @param {Composer} composer */
export function modelText(composer) {
  const value = liveValue(composer, "model");
  if (!value) return composer.props.meta?.modelName ?? null;
  const models =
    composer.replies.get(replyKey(popupRequest("model", scope(composer))))?.models ?? [];
  const entry = models.find((item) => item.value === value);
  const concrete = entry?.value === DEFAULT_MODEL ? entry.resolvedModel : value;
  if (!concrete) return null;
  const named =
    models.find((item) => item.value === concrete) ??
    models.find((item) => item.resolvedModel === concrete && item.value !== DEFAULT_MODEL);
  return named?.displayName ?? modelLabel(concrete);
}
