/** @import { PokeCode } from "../pokecode.js" */

const OPENED = new WeakMap();

/** @param {PokeCode} shell */
export function knownChats(shell) {
  if (shell.link.state.chatsPartial) return null;
  return new Set(shell.link.summaries().map((entry) => entry.chat));
}

/** @param {PokeCode} shell */
export function claimOpened(shell, chat, isNew) {
  const held = OPENED.get(shell) ?? new Map();
  OPENED.set(shell, held);
  const entry = held.get(chat) ?? { users: 0, made: false };
  held.set(chat, entry);
  entry.users += 1;
  entry.made ||= isNew;
  return (bound) => {
    entry.users -= 1;
    if (entry.users === 0) held.delete(chat);
    entry.made &&= !bound;
    return entry.made && entry.users === 0;
  };
}
