export const DOCK_PAD = 12;
export const DOCK_GAP = 8;
export const CARD_MARGIN = 12;
export const CARD_GAP = 8;
export const CARD_PAD_X = 14;
export const CARD_BORDER = 1;
export const BUTTON = 30;
export const SIDE_GAP = 6;
export const METER_GAP = 8;
export const CLOCK_WIDTH = 32;
const METER_FALLBACK_WIDTH = 240;

export function meterWidth(composerWidth) {
  if (typeof composerWidth !== "number") return METER_FALLBACK_WIDTH;
  const card = composerWidth - 2 * (CARD_MARGIN + CARD_BORDER + CARD_PAD_X);
  return Math.max(0, card - BUTTON - SIDE_GAP - CLOCK_WIDTH - METER_GAP);
}

export function cardRect(chat, { card, footer = 0 }) {
  if (!chat) return null;
  const width = chat.width - 2 * (DOCK_PAD + CARD_MARGIN);
  if (!(card > 0) || !(width > 0)) return null;
  const bottom = chat.top + chat.height - Math.max(0, footer) - DOCK_GAP - CARD_GAP;
  const top = Math.max(chat.top, bottom - card);
  return { left: chat.left + DOCK_PAD + CARD_MARGIN, top, width, height: bottom - top };
}
