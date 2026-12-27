export const MAX_LINE = 1048576;

const NEWLINE = 0x0a;
const REPLACEMENT = 0xfffd;
const CHUNK = 4096;
const INVALID = { point: REPLACEMENT, size: 1 };
const LEADS = [
  { from: 0xc2, to: 0xdf, size: 2, mask: 0x1f, min: 0x80 },
  { from: 0xe0, to: 0xef, size: 3, mask: 0x0f, min: 0x800 },
  { from: 0xf0, to: 0xf4, size: 4, mask: 0x07, min: 0x10000 },
];

function sequenceAt(bytes, at) {
  const lead = bytes[at];
  if (lead < 0x80) return { point: lead, size: 1 };
  const shape = LEADS.find(({ from, to }) => lead >= from && lead <= to);
  if (!shape) return INVALID;
  let point = lead & shape.mask;
  for (let offset = 1; offset < shape.size; offset += 1) {
    const byte = bytes[at + offset];
    if (byte === undefined || (byte & 0xc0) !== 0x80) return { point: REPLACEMENT, size: offset };
    point = (point << 6) | (byte & 0x3f);
  }
  const surrogate = point >= 0xd800 && point <= 0xdfff;
  if (point < shape.min || point > 0x10ffff || surrogate)
    return { point: REPLACEMENT, size: shape.size };
  return { point, size: shape.size };
}

export function decodeUtf8(bytes) {
  const parts = [];
  let points = [];
  let at = 0;
  while (at < bytes.length) {
    const { point, size } = sequenceAt(bytes, at);
    points.push(point);
    at += size;
    if (points.length >= CHUNK) {
      parts.push(String.fromCodePoint(...points));
      points = [];
    }
  }
  parts.push(String.fromCodePoint(...points));
  return parts.join("");
}

export function utf8Length(text) {
  let length = 0;
  for (const char of text) {
    const point = char.codePointAt(0);
    if (point < 0x80) length += 1;
    else if (point < 0x800) length += 2;
    else if (point < 0x10000) length += 3;
    else length += 4;
  }
  return length;
}

export function encodeMessage(message) {
  return JSON.stringify(message);
}

export function encodeLine(message) {
  return `${encodeMessage(message)}\n`;
}

export function fitsLine(text, limit = MAX_LINE) {
  return utf8Length(text) <= limit;
}

export function parseMessage(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  return parsed;
}

function concat(parts, total) {
  const joined = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }
  return joined;
}

export function createSplitter(limit = MAX_LINE) {
  let held = [];
  let size = 0;
  const reset = () => {
    held = [];
    size = 0;
  };
  const lineOf = (piece) => {
    const bytes = concat([...held, piece], size + piece.length);
    reset();
    return decodeUtf8(bytes);
  };
  const push = (bytes) => {
    const lines = [];
    let start = 0;
    for (let end = bytes.indexOf(NEWLINE); end !== -1; end = bytes.indexOf(NEWLINE, start)) {
      const piece = bytes.subarray(start, end);
      if (size + piece.length > limit) {
        reset();
        return { lines, overflow: true };
      }
      if (size + piece.length > 0) lines.push(lineOf(piece));
      start = end + 1;
    }
    const rest = bytes.subarray(start);
    if (size + rest.length > limit) {
      reset();
      return { lines, overflow: true };
    }
    if (rest.length > 0) {
      held.push(rest.slice());
      size += rest.length;
    }
    return { lines, overflow: false };
  };
  return { limit, push, reset };
}
