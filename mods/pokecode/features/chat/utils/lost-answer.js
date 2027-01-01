import { COPY } from "../chat.constants.js";

export function lostAnswerOf(view) {
  const lost = view.kind === "engine" ? view.meta?.lost : null;
  if (!lost) return null;
  const said = (text) =>
    lost.queued > 0 ? `${text} ${COPY.lostAnswer.queued(lost.queued)}` : text;
  if (lost.sent !== true) return { text: said(COPY.lostAnswer.unsent), question: null };
  const asked = view.items.findLast((item) => item.type === "user" && item.text);
  return { text: said(COPY.lostAnswer.sent), question: asked?.text ?? null };
}
