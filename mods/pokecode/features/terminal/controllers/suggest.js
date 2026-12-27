import { STATES } from "../utils/screen-state.js";

const MIN_SUGGESTION = 3;

const FRESH = Object.freeze({ armed: false, last: "", text: null });
const COMMAND_START = /^[/!]/;

const eligible = (row) => row.length >= MIN_SUGGESTION && !COMMAND_START.test(row);

function stepInput(entry, row) {
  if (row === "") return { ...entry, last: "", text: null };
  if (row === entry.text) return entry;
  if (entry.armed && entry.last === "" && eligible(row))
    return { armed: false, last: row, text: row };
  return { armed: false, last: row, text: null };
}

function stepSuggestion(entry, read) {
  if (read.state === STATES.working) return { armed: true, last: "", text: null };
  if (read.state !== STATES.input || read.draft === null) return { ...entry, text: null };
  return stepInput(entry, read.draft.text);
}

export function createSuggestions() {
  const table = new Map();

  return {
    observe(address, read) {
      const before = table.get(address) ?? FRESH;
      const next = stepSuggestion(before, read);
      table.set(address, next);
      return next.text !== before.text;
    },
    of: (address) => table.get(address)?.text ?? null,
    spend(address) {
      const entry = table.get(address);
      if (entry === undefined || entry.text === null) return false;
      table.set(address, { ...entry, text: null });
      return true;
    },
    forget: (address) => table.delete(address),
  };
}
