const STRING_LIMITS = Object.freeze([65536, 16384, 4096, 1024, 256]);
const WHOLE_KEYS = Object.freeze(["id", "kind", "tool", "question", "label"]);

const bytes = (value) => Buffer.byteLength(JSON.stringify(value));

const cutText = (text, max) =>
  `${text.slice(0, max).toWellFormed()}… [${text.length - max} characters cut]`;

const tooLong = (value, max) => typeof value === "string" && value.length > max;

function shrink(value, max) {
  if (tooLong(value, max)) return cutText(value, max);
  if (Array.isArray(value)) return value.map((entry) => shrink(entry, max));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, entry]) => key !== "preview" || !tooLong(entry, max))
      .map(([key, entry]) => [key, WHOLE_KEYS.includes(key) ? entry : shrink(entry, max)])
  );
}

const incomplete = (ask) => ({
  ...ask,
  cut: true,
  suggestions: [],
  canAlways: false,
  defaultToNo: true,
});

const hollow = (ask) =>
  incomplete({
    ...ask,
    title: null,
    displayName: null,
    description: null,
    decisionReason: null,
    blockedPath: null,
    input: {},
  });

export function fitAsk(event, limit) {
  for (const max of STRING_LIMITS) {
    const fitted = { ...event, ask: incomplete(shrink(event.ask, max)) };
    if (bytes(fitted) <= limit) return fitted;
  }
  return { ...event, ask: hollow(event.ask) };
}
