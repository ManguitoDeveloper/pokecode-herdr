import { NOTE_MS } from "../chat.constants.js";

export function noteOf(note, ask, address, now) {
  if (note === null || note === undefined) return null;
  if (note.id === ask.id) return note.text;
  if (address !== null && note.address === address && now - note.at < NOTE_MS) return note.text;
  return null;
}

export function keptNote(note, ask) {
  if (note === null || note === undefined || ask === null) return note ?? null;
  return note.id === ask.id ? note : null;
}
