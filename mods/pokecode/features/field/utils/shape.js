const LOOK_ONLY = new Set([
  "row",
  "beat",
  "beats",
  "hopUntil",
  "halted",
  "last",
  "legs",
  "visit",
  "home",
  "info",
]);
const KEPT_MODES = new Set(["camp", "emerging", "fading"]);

function replacer(key, value) {
  if (LOOK_ONLY.has(key)) return undefined;
  if (key === "mode") return KEPT_MODES.has(value) ? value : "out";
  return value;
}

export function shapeOf(creature) {
  return JSON.stringify(creature, replacer);
}
