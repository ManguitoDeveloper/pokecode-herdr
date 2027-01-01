import { STATES } from "../utils/screen-state.js";

const MIN_SUGGESTION = 3;

const FRESH = Object.freeze({ armed: false, last: "", text: null, busy: false });
const COMMAND_START = /^[/!]/;

const eligible = (row) => row.length >= MIN_SUGGESTION && !COMMAND_START.test(row);

function stepInput(entry, row) {
  if (row === "") return { ...entry, last: "", text: null };
  if (row === entry.text) return entry;
  if (entry.armed && entry.last === "" && eligible(row))
    return { ...entry, armed: false, last: row, text: row };
  return { ...entry, armed: false, last: row, text: null };
}

function stepSuggestion(entry, read) {
  if (read.state === STATES.working) return { ...entry, armed: true, last: "", text: null };
  if (read.state !== STATES.input || read.draft === null) return { ...entry, text: null };
  return stepInput(entry, read.draft.text);
}

export function createSuggestions() {
  const table = new Map();
  const entryOf = (address) => table.get(address) ?? FRESH;

  return {
    observe(address, read) {
      const before = entryOf(address);
      const next = stepSuggestion(before, read);
      table.set(address, next);
      return next.text !== before.text;
    },
    status(address, status) {
      const before = entryOf(address);
      const busy = status === "working";
      if (busy === before.busy) return;
      const turn = { armed: true, last: "", text: null };
      table.set(address, { ...before, ...(busy && turn), busy });
    },
    disarm(address) {
      table.set(address, { ...entryOf(address), armed: false });
    },
    of: (address) => table.get(address)?.text ?? null,
    spend(address) {
      const entry = table.get(address);
      if (entry === undefined || entry.text === null) return false;
      table.set(address, { ...entry, text: null });
      return true;
    },
  };
}
