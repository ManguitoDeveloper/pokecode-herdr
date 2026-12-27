const HASH_SEED = 5381;

export function hashOf(text) {
  let hash = HASH_SEED;
  for (const char of String(text)) hash = ((hash * 33) ^ char.codePointAt(0)) >>> 0;
  return hash;
}
