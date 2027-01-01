import { fitAsk } from "./askfit.mjs";
import { LIMITS } from "./protocol.mjs";

export const ENVELOPE_BYTES = 1024;
const ROW_TEXT_LIMITS = Object.freeze([16384, 4096, 1024, 256]);

const bytes = (value) => Buffer.byteLength(JSON.stringify(value));

export const tooLargeItem = (id) => ({
  id,
  type: "error",
  kind: "too_large",
  text: "This message is too large to show here.",
});

function fitItem(item, limit) {
  if (bytes(item) <= limit) return item;
  return tooLargeItem(item.id);
}

function fitList(event, limit) {
  const items = event.items.map((item) => fitItem(item, limit / 2));
  const sizes = items.map(bytes);
  let room = limit - bytes({ ...event, items: [] });
  let first = items.length;
  while (first > 0 && sizes[first - 1] + 1 <= room) {
    first -= 1;
    room -= sizes[first] + 1;
  }
  return { ...event, items: items.slice(first), more: event.more || first > 0 };
}

const cutRow = (row, key, max) => {
  if (!(row[key]?.length > max)) return row;
  return { ...row, [key]: `${row[key].slice(0, max).toWellFormed()}…`, cut: true };
};

function rowsThatFit(rows, room) {
  let left = room;
  return rows.filter((row) => {
    const size = bytes(row) + 1;
    if (size > left) return false;
    left -= size;
    return true;
  });
}

export function fitRows(fields, list, text, limit = LIMITS.LINE_BYTES - ENVELOPE_BYTES) {
  if (bytes(fields) <= limit) return fields;
  let rows = fields[list];
  for (const max of ROW_TEXT_LIMITS) {
    rows = fields[list].map((row) => cutRow(row, text, max));
    const cut = { ...fields, [list]: rows, cut: true };
    if (bytes(cut) <= limit) return cut;
  }
  const room = limit - bytes({ ...fields, [list]: [], cut: true });
  return { ...fields, [list]: rowsThatFit(rows, room), cut: true };
}

const FITTERS = {
  ask: fitAsk,
  snapshot: fitList,
  page: fitList,
  item: (event, limit) => ({ ...event, item: fitItem(event.item, limit - ENVELOPE_BYTES) }),
  patch: () => null,
  queue: (event, limit) => fitRows(event, "queued", "text", limit),
};

export function fit(event, limit = LIMITS.LINE_BYTES - 1) {
  const fitter = FITTERS[event.ev];
  if (!fitter || bytes(event) <= limit) return event;
  return fitter(event, limit);
}
