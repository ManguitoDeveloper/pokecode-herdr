export const PENDING_MAX = 16;

const MINUTE = 60_000;

export function createSlots(max = PENDING_MAX) {
  const waiting = new Set();

  function enter(evict) {
    for (const oldest of waiting) {
      if (waiting.size < max) break;
      waiting.delete(oldest);
      oldest.evict();
    }
    const slot = { evict };
    waiting.add(slot);
    return () => waiting.delete(slot);
  }

  return { enter };
}

export function createThrottle({ max = 5, windowMs = MINUTE, now = Date.now } = {}) {
  let since = -Infinity;
  let count = 0;
  return () => {
    if (now() - since >= windowMs) {
      since = now();
      count = 0;
    }
    count += 1;
    return count <= max;
  };
}
