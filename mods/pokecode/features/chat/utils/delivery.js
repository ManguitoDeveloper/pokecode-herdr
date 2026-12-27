const UNSENT = Object.freeze({ label: "Not sent", ink: "red" });
const UNCONFIRMED = Object.freeze({ label: "Not confirmed", ink: "red" });
const paused = (words) => Object.freeze({ label: `Paused \u00b7 ${words}`, ink: "red" });
const PAUSED_BY_WHY = Object.freeze({
  stopped: paused("you stopped the turn, press Send now"),
  asked: paused("answer in the terminal, then Send now"),
  draft: paused("clear the text in the terminal first"),
  fresh: paused("this looks like a new chat"),
  unconfirmed: paused("check the terminal before going on"),
  other: paused("press Send now to go on"),
});
const WAITING = Object.freeze({ label: "Waiting", ink: "t3" });

export function deliveryOf(item, awaited = false) {
  if (item.pending !== true) return null;
  if (item.queued === true)
    return item.paused === true ? PAUSED_BY_WHY[item.why ?? "other"] : WAITING;
  if (item.unsent === true) return UNSENT;
  if (item.unconfirmed === true) return UNCONFIRMED;
  return awaited ? WAITING : null;
}
