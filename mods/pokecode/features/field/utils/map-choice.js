export const RANDOM = "random";

export function emptyChoices() {
  return { default: RANDOM, tabs: {} };
}

export function readChoices(text) {
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    return emptyChoices();
  }
  const raw = parsed?.tabs;
  const entries = raw && typeof raw === "object" ? Object.entries(raw) : [];
  return {
    default: typeof parsed?.default === "string" ? parsed.default : RANDOM,
    tabs: Object.fromEntries(entries.filter(([, choice]) => typeof choice === "string")),
  };
}

export function writeChoices(choices) {
  return `${JSON.stringify({ default: choices.default, tabs: choices.tabs })}\n`;
}

export function choiceOf(choices, tab) {
  return choices.tabs[tab] ?? choices.default;
}

export function indexIn(choice, keys) {
  const index = keys.indexOf(choice);
  return index === -1 ? null : index;
}

export function chosenIn(choices, tab, keys) {
  if (!choices) return null;
  return indexIn(choiceOf(choices, tab), keys);
}

export function keyIn(choice, keys) {
  return indexIn(choice, keys) === null ? RANDOM : choice;
}

const filesOf = (maps) => maps.maps.map((entry) => entry.file);

export function indexOfChoice(choice, maps) {
  return indexIn(choice, filesOf(maps));
}

export function chosenIndex(choices, tab, maps) {
  return chosenIn(choices, tab, filesOf(maps));
}

export function keyOf(choice, maps) {
  return keyIn(choice, filesOf(maps));
}

export function setChoice(choices, tab, choice) {
  if (tab === null) return choices;
  return { ...choices, tabs: { ...choices.tabs, [tab]: choice } };
}

export function setDefault(choices, choice) {
  return { ...choices, default: choice };
}

export function pruneChoices(choices, live) {
  if (live.size === 0) return choices;
  const kept = Object.entries(choices.tabs).filter(([tab]) => live.has(tab));
  if (kept.length === Object.keys(choices.tabs).length) return choices;
  return { ...choices, tabs: Object.fromEntries(kept) };
}
