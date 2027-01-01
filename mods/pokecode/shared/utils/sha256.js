const BLOCK = 64;

function nthPrime(index) {
  let found = -1;
  let candidate = 1;
  while (found < index) {
    candidate += 1;
    let prime = true;
    for (let divisor = 2; divisor * divisor <= candidate; divisor += 1)
      if (candidate % divisor === 0) prime = false;
    if (prime) found += 1;
  }
  return candidate;
}

const fraction = (value) => Math.floor((value % 1) * 2 ** 32) >>> 0;
const ROUND_CONSTANTS = Array.from({ length: 64 }, (_, index) =>
  fraction(Math.cbrt(nthPrime(index)))
);
const INITIAL = Array.from({ length: 8 }, (_, index) => fraction(Math.sqrt(nthPrime(index))));

function utf8(text) {
  const bytes = [];
  for (let index = 0; index < text.length; index += 1) {
    let code = text.charCodeAt(index);
    const next = text.charCodeAt(index + 1);
    if (code >= 0xd800 && code < 0xdc00 && next >= 0xdc00 && next < 0xe000) {
      code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
      index += 1;
    }
    if (code < 0x80) bytes.push(code);
    if (code >= 0x80 && code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    if (code >= 0x800 && code < 0x10000)
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    if (code >= 0x10000)
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 63),
        0x80 | ((code >> 6) & 63),
        0x80 | (code & 63)
      );
  }
  return bytes;
}

function padded(bytes) {
  const out = [...bytes, 0x80];
  while (out.length % 64 !== 56) out.push(0);
  const bits = bytes.length * 8;
  for (const word of [Math.floor(bits / 2 ** 32), bits >>> 0])
    out.push((word >>> 24) & 255, (word >>> 16) & 255, (word >>> 8) & 255, word & 255);
  return out;
}

const rotr = (value, count) => (value >>> count) | (value << (32 - count));

function schedule(block, offset) {
  const words = new Array(64);
  for (let index = 0; index < 16; index += 1) {
    const at = offset + index * 4;
    const word = (block[at] << 24) | (block[at + 1] << 16) | (block[at + 2] << 8) | block[at + 3];
    words[index] = word >>> 0;
  }
  for (let index = 16; index < 64; index += 1) {
    const a = words[index - 15];
    const b = words[index - 2];
    const low = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
    const high = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
    words[index] = (words[index - 16] + low + words[index - 7] + high) >>> 0;
  }
  return words;
}

function compress(state, words) {
  let [a, b, c, d, e, f, g, h] = state;
  for (let index = 0; index < 64; index += 1) {
    const sum1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
    const choice = (e & f) ^ (~e & g);
    const first = (h + sum1 + choice + ROUND_CONSTANTS[index] + words[index]) >>> 0;
    const sum0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
    const majority = (a & b) ^ (a & c) ^ (b & c);
    [h, g, f, e, d, c, b, a] = [
      g,
      f,
      e,
      (d + first) >>> 0,
      c,
      b,
      a,
      (first + sum0 + majority) >>> 0,
    ];
  }
  return state.map((value, index) => (value + [a, b, c, d, e, f, g, h][index]) >>> 0);
}

function digest(input) {
  const bytes = padded(input);
  let state = INITIAL;
  for (let offset = 0; offset < bytes.length; offset += 64)
    state = compress(state, schedule(bytes, offset));
  return state;
}

const hex = (words) => words.map((word) => word.toString(16).padStart(8, "0")).join("");

const bytesOf = (words) =>
  words.flatMap((word) => [word >>> 24, (word >>> 16) & 255, (word >>> 8) & 255, word & 255]);

export function sha256Hex(text) {
  return hex(digest(utf8(text)));
}

export function hmacSha256Hex(key, message) {
  const long = utf8(key);
  const short = long.length > BLOCK ? bytesOf(digest(long)) : long;
  const block = [...short, ...new Array(BLOCK - short.length).fill(0)];
  const inner = digest([...block.map((byte) => byte ^ 0x36), ...utf8(message)]);
  return hex(digest([...block.map((byte) => byte ^ 0x5c), ...bytesOf(inner)]));
}
