import { setShared, shared } from "herdr";

const MOVING_KEY = "pokecode.moving";
export const MOVE_CLAIM_MS = 15000;

/** @returns {Record<string, number>} */
function claims() {
  const held = shared(MOVING_KEY);
  return held && typeof held === "object" ? { ...held } : {};
}

export function claimMove(chat) {
  const held = claims();
  if (Date.now() - (held[chat] ?? 0) < MOVE_CLAIM_MS) return false;
  setShared(MOVING_KEY, { ...held, [chat]: Date.now() });
  return true;
}

export function dropMoveClaim(chat) {
  const { [chat]: claimed, ...rest } = claims();
  if (claimed !== undefined) setShared(MOVING_KEY, rest);
}
