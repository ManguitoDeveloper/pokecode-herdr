import { LIMITS } from "./protocol.mjs";

const ENVELOPE_BYTES = 1024;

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

const FITTERS = {
  snapshot: fitList,
  page: fitList,
  item: (event, limit) => ({ ...event, item: fitItem(event.item, limit - ENVELOPE_BYTES) }),
  patch: () => null,
};

export function fit(event, limit = LIMITS.LINE_BYTES - 1) {
  const fitter = FITTERS[event.ev];
  if (!fitter || bytes(event) <= limit) return event;
  return fitter(event, limit);
}
