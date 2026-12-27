const BRACKETED_MENTION = /@\[([^\]\n]{0,1000})\]/g;

export const unbracketMentions = (text) => String(text).replace(BRACKETED_MENTION, "@$1");
