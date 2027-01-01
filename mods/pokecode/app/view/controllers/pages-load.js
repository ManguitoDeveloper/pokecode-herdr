/** @import PokeCodeView from "../view.js" */
import { giveUpOverdue, TimedOut } from "../../../shared/lib/clock/within.js";
import { Unread } from "../../../shared/lib/io/late-read.js";
import { errorOf } from "../../../shared/lib/io/pulse-record.js";
import { note } from "./pulse.js";
import { createRetriedLoad } from "./retried-load.js";

/** @param {PokeCodeView} view */
function reasonOf(view, thrown) {
  if (thrown === null) return "missing";
  if (view.pc.building) return "build";
  if (thrown.error instanceof TimedOut) return "hang";
  return "error";
}

/** @param {PokeCodeView} view */
export function createPagesLoad(view) {
  const noted = new Set();
  const load = createRetriedLoad(view, {
    run: (_failures, cx) => view.pc.start(cx),
    final: () => view.pc.building,
    failed: (thrown) => {
      const reason = reasonOf(view, thrown);
      if (noted.has(reason)) return;
      noted.add(reason);
      if (thrown === null) return note(view, "pages", { reason });
      console.error(thrown.error);
      note(view, "pages", { reason, ...errorOf(thrown.error) });
    },
    again: (cx) => cx.notify(),
  });
  const unread = new Set();

  function retry() {
    giveUpOverdue(view.clock);
    load.retry();
  }

  function noteRead(error) {
    if (error instanceof Unread) return;
    const reason = error instanceof TimedOut ? "hang" : "error";
    if (unread.has(reason)) return;
    unread.add(reason);
    console.error(error);
    note(view, "pages", { reason });
  }

  return { ...load, retry, noteRead };
}
