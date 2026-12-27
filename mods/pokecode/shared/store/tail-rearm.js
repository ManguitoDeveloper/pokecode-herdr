export const REARM_MS = Object.freeze([30000, 60000, 120000]);

export function rearmDelay(count) {
  return REARM_MS[Math.min(count, REARM_MS.length - 1)];
}
