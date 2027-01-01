/** @import { Chat } from "../chat.js" */
import { heldAsks } from "../../../shared/store/held-cards.js";
import { DOCKED_KINDS } from "../chat.constants.js";
import {
  HELD_COPY,
  HELD_ENDED,
  HELD_LATE,
  HELD_NOTE_MS,
  HELD_TITLES,
  HELD_TOOL_TITLES,
  otherToolTitle,
  quotable,
} from "../utils/held-copy.js";
import { heldSignature } from "../utils/held-doc.js";
import { markedInline } from "../utils/visible.js";

const SESSION_SHOWN = 8;
const TYPED = ["reason", "note"];
const PER_QUESTION = ["other", "notes"];

const titleOf = (ask) =>
  HELD_TITLES[ask.kind] ?? HELD_TOOL_TITLES[ask.tool] ?? otherToolTitle(markedInline(ask.tool));

const placedHere = (chat, view, key) =>
  view.tab !== null && view.tab !== undefined && chat.props.held?.get(key) === view.tab;

const liveHere = (chat, view) =>
  heldAsks(chat.props.state).filter((card) => placedHere(chat, view, card.chat));

const titleAt = (view, tab) => view.chips?.find((entry) => entry.tab === tab)?.title;

const titleShown = (title) => markedInline(quotable(title));

function claimsOf(view, ask) {
  const session = markedInline(String(ask.session).slice(0, SESSION_SHOWN));
  if (!ask.tab) return HELD_COPY.session(session);
  return HELD_COPY.claims(titleShown(titleAt(view, ask.tab) ?? ask.tab), session);
}

function matchedOf(view) {
  const title = titleAt(view, view.tab);
  return title ? HELD_COPY.matched(titleShown(title)) : "";
}

/** @param {Chat} chat */
export function heldCardOf(chat, view) {
  const cards = liveHere(chat, view);
  if (cards.length === 0) return null;
  const [{ chat: key, ask }] = cards;
  const folder = view.terminal?.cwd ?? view.folder;
  return {
    ...ask,
    title: titleOf(ask),
    held: {
      chat: key,
      count: cards.length,
      claims: claimsOf(view, ask),
      matched: matchedOf(view),
      folder: folder ? HELD_COPY.folder(markedInline(folder)) : "",
    },
  };
}

const unread = (record, late) =>
  record.why !== "answered" || record.by === "other" || late !== undefined;

function endedText(why) {
  if (why === "answered") return HELD_ENDED.outside;
  return HELD_ENDED[why] ?? HELD_ENDED.unknown;
}

function lineText(why, late) {
  if (late === undefined) return endedText(why);
  if (late === "answered") return HELD_LATE.answered;
  return HELD_LATE.other(endedText(late));
}

const typedOf = (draft) =>
  [...TYPED.map((name) => draft?.[name]), ...PER_QUESTION.flatMap((name) => draft?.[name] ?? [])]
    .filter(Boolean)
    .join("\n");

function recordsHere(chat, view) {
  return [...(chat.props.state?.ended ?? [])]
    .filter(([key]) => placedHere(chat, view, key))
    .filter(
      ([, record]) =>
        Date.now() - record.at < HELD_NOTE_MS || typedOf(chat.heldDrafts?.get(record.id)) !== ""
    )
    .filter(([, record]) => unread(record, chat.heldLate?.get(record.id)))
    .sort(([, a], [, b]) => b.at - a.at)
    .map(([key, record]) => ({ id: record.id, chat: key, why: record.why }));
}

function orphansHere(chat, view) {
  const state = chat.props.state;
  const live = new Set(heldAsks(state).map((card) => card.ask.id));
  const recorded = new Set([...(state?.ended?.values() ?? [])].map((record) => record.id));
  return [...(chat.heldDrafts ?? [])]
    .filter(([id, draft]) => draft.tab === view.tab && !live.has(id) && !recorded.has(id))
    .filter(([id, draft]) => !chat.heldSent.has(id) && typedOf(draft) !== "")
    .map(([id, draft]) => ({ id, chat: draft.chat, why: "unknown" }));
}

/** @param {Chat} chat */
export function heldLineOf(chat, view) {
  const [found] = [...recordsHere(chat, view), ...orphansHere(chat, view)];
  if (found === undefined) return null;
  return {
    id: found.id,
    chat: found.chat,
    text: lineText(found.why, chat.heldLate?.get(found.id)),
    typed: typedOf(chat.heldDrafts?.get(found.id)),
  };
}

/** @param {Chat} chat */
export const docks = (chat, view, kind) =>
  (chat.props.page ?? "chat") === "chat" &&
  (DOCKED_KINDS.includes(kind) ||
    heldCardOf(chat, view) !== null ||
    heldLineOf(chat, view) !== null);

/** @param {Chat} chat */
export function seenOf(chat, ask) {
  const shown = chat.props.open && chat.props.page === "chat";
  const unseen = Boolean(ask?.held) && !shown;
  return { shown, unseen, seen: unseen ? null : ask };
}

/** @param {Chat} chat */
export function offerHeld(chat, view, ask, take) {
  const answerable =
    ask !== null && ask.kind !== "readonly" && (ask.kind !== "terminal" || ask.choices === true);
  const hub = chat.props.askHub;
  if (hub) {
    hub.pending = answerable;
    hub.aside = !answerable && heldLineOf(chat, view) !== null;
    hub.take = (cx) => (answerable ? take(cx) : chat.heldFocus?.[0]?.focus());
  }
  return answerable;
}

const valueOf = (input) => input?.value() ?? "";

/** @param {Chat} chat */
function saveDraft(chat) {
  const { id, held, form, page, sheet, seen } = chat.askUi;
  const inputs = chat.inputs;
  if (!held || !inputs) return;
  chat.heldDrafts.set(id, {
    ...held,
    form,
    page,
    sheet,
    seen,
    ...Object.fromEntries(TYPED.map((name) => [name, valueOf(inputs[name])])),
    ...Object.fromEntries(PER_QUESTION.map((name) => [name, inputs[name].map(valueOf)])),
  });
}

/** @param {Chat} chat */
function fillInputs(chat, draft) {
  const inputs = chat.inputs;
  if (!inputs) return;
  for (const name of TYPED) inputs[name].set_value(draft?.[name] ?? "");
  for (const name of PER_QUESTION)
    inputs[name].forEach((input, at) => input.set_value(draft?.[name]?.[at] ?? ""));
}

/** @param {Chat} chat */
export function leaveHeld(chat) {
  if (!chat.askUi.held) return;
  if (!chat.heldSent.has(chat.askUi.id)) saveDraft(chat);
  fillInputs(chat, null);
}

const withoutPicks = (draft) =>
  draft && Object.fromEntries(TYPED.map((name) => [name, draft[name]]));

/** @param {Chat} chat */
export function enterHeld(chat, view, ask) {
  if (!ask?.held) return;
  const doc = heldSignature(ask);
  chat.askUi.held = { chat: ask.held.chat, tab: view.tab, doc };
  const draft = chat.heldDrafts.get(ask.id);
  const same = draft?.doc === doc;
  fillInputs(chat, same ? draft : withoutPicks(draft));
  if (!same) return;
  const { form, page, sheet, seen } = draft;
  chat.askUi = { ...chat.askUi, form, page, sheet, seen };
}

/** @param {Chat} chat */
function note(chat, ask, text) {
  chat.askNote = { id: ask.id, address: null, at: Date.now(), text };
}

/** @param {Chat} chat */
export function answerHeld(chat, ask, payload, cx) {
  saveDraft(chat);
  chat.sending.add(ask.id);
  chat.heldSent.add(ask.id);
  chat.askNote = null;
  const unsent = () => {
    chat.sending.delete(ask.id);
    chat.heldSent.delete(ask.id);
  };
  Promise.resolve(chat.props.link.request("answer", { chat: ask.held.chat, ...payload })).then(
    (reply) => {
      if (reply?.delivered !== false) chat.heldDrafts.delete(ask.id);
      if (reply?.delivered === false) {
        unsent();
        chat.heldLate.set(ask.id, reply.why);
        note(chat, ask, lineText(reply.why, reply.why));
      }
      cx.notify();
    },
    () => {
      unsent();
      note(chat, ask, HELD_LATE.failed);
      cx.notify();
    }
  );
}

/** @param {Chat} chat */
export function dropHeldLine(chat, line, cx) {
  chat.heldDrafts.delete(line.id);
  chat.heldLate.delete(line.id);
  if (chat.props.state.ended.get(line.chat)?.id === line.id) chat.props.link.dismissHeld(line.chat);
  cx.notify();
}

/** @param {Chat} chat */
export function keepHeldText(chat, line, cx) {
  chat.props.handlers?.keepText?.(line.typed);
  dropHeldLine(chat, line, cx);
}
