export function liftOf(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, value);
}
