/** @import { PokeCode } from "../pokecode.js" */
import { draftOfEntries } from "../../../features/terminal/utils/queue-rules.js";
import {
  addPending,
  pendingEntry,
  removePending,
  unsentPending,
} from "../../../features/terminal/utils/chat.js";
import { noop } from "../utils/noop.js";
import { existing } from "./waiting-file.js";
import { touch } from "./frame.js";

export function joined(...parts) {
  const found = parts.filter(Boolean);
  return found.length < 2 ? found[0] : draftOfEntries(found);
}

const onScreen = (shell, { address, id }) =>
  (shell.pending.get(address) ?? []).some((entry) => entry.id === id && entry.echo === undefined);

/** @param {PokeCode} shell */
async function takeIn(shell, key, draft) {
  const images = await existing(draft.images).catch(() => draft.images);
  const read = { ...draft, images };
  const { recovered, bubbles } = shell.waiting;
  const bubble = bubbles.get(key);
  if (bubble !== undefined && !onScreen(shell, bubble)) {
    dropBubble(shell, key);
    recovered.set(key, read);
    return;
  }
  recovered.set(key, joined(read, recovered.get(key)));
  if (bubble !== undefined) show(shell, bubble.address, key);
}

/** @param {PokeCode} shell */
export function load(shell) {
  shell.waiting.loaded ??= shell.waiting.file.read().then(
    async (held) => {
      for (const [key, draft] of held) await takeIn(shell, key, draft);
    },
    (error) => {
      shell.waiting.loaded = null;
      throw error;
    }
  );
  return shell.waiting.loaded;
}

/** @param {PokeCode} shell */
export function save(shell) {
  shell.waiting.io = shell.waiting.io
    .then(async () => {
      await load(shell);
      const { boxed, recovered } = shell.waiting;
      const keys = new Set([...boxed.keys(), ...recovered.keys()]);
      const held = Object.fromEntries(
        [...keys].map((key) => [key, joined(boxed.get(key), recovered.get(key))])
      );
      for (const { address, session, draft } of shell.waiting.queue.drafts()) {
        const key = session ?? address;
        held[key] = joined(held[key], draft);
      }
      await shell.waiting.file.write(held);
    })
    .catch(noop);
  return shell.waiting.io;
}

export const shows = (shell, address) =>
  shell.ui.open && shell.page === "chat" && shell.active().terminal?.address === address;

/** @param {PokeCode} shell */
function dropBubble(shell, key) {
  const bubble = shell.waiting.bubbles.get(key);
  if (bubble === undefined) return;
  const list = shell.pending.get(bubble.address) ?? [];
  shell.pending.set(bubble.address, removePending(list, bubble.id));
  shell.waiting.bubbles.delete(key);
}

/** @param {PokeCode} shell */
export function forget(shell, key) {
  dropBubble(shell, key);
  shell.waiting.recovered.delete(key);
  touch(shell);
  save(shell);
}

/** @param {PokeCode} shell */
function take(shell, key, record) {
  shell.waiting.boxed.set(key, record);
  forget(shell, key);
}

/** @param {PokeCode} shell */
function kept(shell, key, draft) {
  const { boxed } = shell.waiting;
  if (draft === null) boxed.delete(key);
  if (draft !== null) boxed.set(key, { at: Date.now(), ...boxed.get(key), ...draft });
  save(shell);
}

export const backOf = (shell, key, record) => ({
  text: record.text,
  images: record.images,
  taken: () => take(shell, key, record),
  kept: (draft) => kept(shell, key, draft),
});

/** @param {PokeCode} shell */
export function show(shell, address, key) {
  const record = shell.waiting.recovered.get(key);
  dropBubble(shell, key);
  shell.counter += 1;
  const entry = { ...pendingEntry(record, shell.counter, Date.now()), back: true };
  const list = addPending(shell.pending.get(address) ?? [], entry);
  shell.pending.set(address, unsentPending(list, entry.id));
  shell.waiting.bubbles.set(key, { address, id: entry.id });
  touch(shell);
  if (!shows(shell, address)) return;
  const { chat } = shell.active().terminal;
  shell.sendInbox("returned", { chat, ...backOf(shell, key, record) });
}
