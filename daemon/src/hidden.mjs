export const HIDDEN_CHARS = String.raw`\p{Cc}\p{Cf}\p{Co}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\p{Variation_Selector}⠀`;

const HIDDEN = new RegExp(`[${HIDDEN_CHARS}]`, "u");

export const hasHiddenChars = (text) => typeof text === "string" && HIDDEN.test(text);

const EVERY_HIDDEN = new RegExp(`[${HIDDEN_CHARS}]`, "gu");

export const clearHidden = (text) =>
  text.replace(EVERY_HIDDEN, (found) => (/\s/.test(found) ? " " : ""));
