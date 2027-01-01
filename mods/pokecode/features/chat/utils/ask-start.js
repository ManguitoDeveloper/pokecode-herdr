import { askRows } from "../components/ask-cards.js";

const rowAt = (ask, key) =>
  askRows({ ask, stage: "choose", index: 0 }).findIndex((row) => row.key === key);

export const guardsAllow = (ask) => Boolean(ask?.held) && ask.kind !== "question";

export const locksAllow = (ask) => ask?.cut === true && ["permission", "plan"].includes(ask.kind);

const REFUSALS = new Set(["deny", "keep"]);

export function startIndex(ask) {
  if (guardsAllow(ask)) return rowAt(ask, "more") === -1 ? rowAt(ask, "deny") : rowAt(ask, "more");
  if (ask?.defaultToNo !== true) return 0;
  return Math.max(0, rowAt(ask, "deny"));
}

export function stagedUi(ui, ask, { stage, n = null }) {
  const home = stage === "choose" && guardsAllow(ask);
  const wait = home && { at: Date.now(), burst: 0 };
  return { ...ui, stage, index: home ? startIndex(ask) : 0, n, ...wait };
}

export const sheetUi = (ui, to) => ({
  ...ui,
  sheet: to.sheet,
  seen: Math.max(ui.seen, to.seen),
  index: to.index,
  at: Date.now(),
  burst: 0,
});

export function homeIndex(rows) {
  const more = rows.findIndex((row) => row.key === "more");
  return more === -1
    ? Math.max(
        0,
        rows.findIndex((row) => REFUSALS.has(row.key))
      )
    : more;
}
