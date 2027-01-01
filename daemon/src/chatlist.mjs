import { LIMITS } from "./protocol.mjs";

const OTHER_FIELDS_BYTES = 65536;
const NAME_LIMIT = 60;
const ACTIVE_STATES = Object.freeze(["starting", "working", "blocked"]);

export const TEXT_LIMITS = Object.freeze({ CWD: 4096, NAME: 200 });

export function capTitle(title) {
  if (typeof title !== "string") return title;
  const points = [...title.slice(0, NAME_LIMIT * 4)];
  if (title.length <= NAME_LIMIT * 4 && points.length <= NAME_LIMIT) return title;
  return `${points
    .slice(0, NAME_LIMIT - 1)
    .join("")
    .trimEnd()}…`;
}

const rank = (chat) => {
  if (ACTIVE_STATES.includes(chat.state)) return 0;
  return chat.pinned ? 1 : 2;
};

const byNeed = (a, b) => rank(a) - rank(b) || b.updated - a.updated;

const bytes = (value) => Buffer.byteLength(JSON.stringify(value)) + 1;

export function pageChats(
  list,
  { from = 0, budget = LIMITS.LINE_BYTES - OTHER_FIELDS_BYTES } = {}
) {
  const sizes = list.map(bytes);
  if (from === 0 && sizes.reduce((sum, size) => sum + size, 2) <= budget) return { chats: list };
  const ordered = [...list].sort(byNeed);
  const chats = [];
  let room = budget - 2;
  let next = from;
  for (const chat of ordered.slice(from)) {
    const size = bytes(chat);
    if (size > room && chats.length > 0) break;
    next += 1;
    if (size > room) continue;
    chats.push(chat);
    room -= size;
  }
  if (next >= ordered.length) return { chats };
  return { chats, moreChats: true, next };
}
