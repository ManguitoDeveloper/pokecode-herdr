/** @import { Composer } from "../composer.js" */

const UNANSWERED = new Set(["timeout", "link_down"]);
const UNANSWERED_KEPT = 64;
const ID_RADIX = 36;
const RESENT = new WeakSet();

const newId = () =>
  `${Date.now().toString(ID_RADIX)}-${Math.random().toString(ID_RADIX).slice(2, 10)}`;

/** @param {Record<string, any>} args */
const contentKey = ({ chat, text, images, files }) => JSON.stringify([chat, text, images, files]);

/** @param {Composer} composer */
export function keepId(composer, { id, ...args }) {
  if (id !== undefined) composer.unanswered.set(id, contentKey(args));
}

/** @param {Composer} composer */
export function stampMessage(composer, op) {
  if (op.op !== "send") return op;
  const key = contentKey(op.args);
  const kept = [...composer.unanswered].find(([, known]) => known === key)?.[0];
  composer.unanswered.delete(kept);
  const stamped = { ...op, args: { ...op.args, id: kept ?? newId() } };
  if (kept !== undefined) RESENT.add(stamped);
  return stamped;
}

/** @param {Composer} composer */
export function noteUnanswered(composer, op, error) {
  const { id } = op.args;
  if (id === undefined || !(RESENT.has(op) || UNANSWERED.has(error?.code))) return;
  composer.unanswered.set(id, contentKey(op.args));
  if (composer.unanswered.size > UNANSWERED_KEPT)
    composer.unanswered.delete(composer.unanswered.keys().next().value);
}
