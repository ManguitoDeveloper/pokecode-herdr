const HIDDEN =
  /[\p{Cc}\p{Cf}\p{Co}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\p{Variation_Selector}\u2800]/u;
const HIDDEN_ALL = new RegExp(HIDDEN.source, "gu");
const MENTION_BREAKERS = /["\\]/;

export const HIDDEN_NAME_NOTICE = "That name has hidden characters, so it was not attached.";

export function hasHiddenChars(text) {
  return typeof text === "string" && HIDDEN.test(text);
}

export function isMentionable(text) {
  return typeof text === "string" && !HIDDEN.test(text) && !MENTION_BREAKERS.test(text);
}

export function stripHidden(text) {
  return String(text ?? "").replace(HIDDEN_ALL, "");
}

export function leftTruncate(text, max) {
  if (text.length <= max) return text;
  return `…${text.slice(text.length - (max - 1))}`;
}
