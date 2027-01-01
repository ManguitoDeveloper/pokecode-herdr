/** @import PokeCodeView from "../view.js" */
import { notify } from "herdr";
import { exec } from "../../../shared/lib/io/commands.js";
import { announceCreatures, unpackCreatures } from "../../../shared/lib/sprites/sprites.js";

const TITLE = "Creatures";
const PREPARING = "Getting your creatures ready. You can use the map meanwhile.";
const REPAIRED = "Some creature pictures were repaired. Open Herdr again to see them.";
const RETRY = "PokeCode tries again the next time it starts.";
const AGAIN =
  "Open Herdr again. If this message comes back, copy PokeCode's files in again, as its install guide shows.";
const FAILURE_BY_REASON = Object.freeze({
  "no-index": `The list of creature pictures is missing. ${AGAIN}`,
  "bad-index": `The list of creature pictures is damaged or incomplete. ${AGAIN}`,
  damaged: `Some creature pictures are missing or damaged. ${AGAIN}`,
  "disk-full": `There is not enough disk space for the creatures. Make sure at least 500 MB is free. ${RETRY}`,
  "read-only": `PokeCode cannot save files in its own folder. Check that folder's permissions. ${RETRY}`,
  busy: `Another window was still getting the creatures ready. Reopen this one in a few minutes. ${RETRY}`,
  failed: `PokeCode could not get your creatures ready. If Apple's Command Line Tools are missing, run xcode-select --install in Terminal. ${RETRY}`,
  timeout: `Getting the creatures ready took more than 10 minutes, so it was stopped. ${RETRY}`,
});

const told = new Set();

function tell(key, body, level) {
  if (told.has(key)) return;
  told.add(key);
  notify({ title: TITLE, body, level });
}

function tellFailure(reason) {
  const known = Object.hasOwn(FAILURE_BY_REASON, reason) ? reason : "failed";
  tell("failure", FAILURE_BY_REASON[known], "error");
}

/** @param {PokeCodeView} view */
function repaint(view, cx) {
  cx.notify();
  if (view.pc !== null) {
    view.pc.signature = "";
    view.pc.syncChildren();
  }
  announceCreatures();
}

/** @param {PokeCodeView} view */
export function showCreatures(view, cx) {
  const found = view.creatures;
  if (!found?.indexed) return;
  if (!found.finished) tell("preparing", PREPARING, "info");
  cx.spawn(async (cx) => {
    const outcome = await unpackCreatures(found.base, exec);
    if (!outcome.ok) return tellFailure(outcome.reason);
    if (found.current) {
      if (outcome.state !== "done") return undefined;
      tell("repaired", REPAIRED, "info");
    }
    return repaint(view, cx);
  });
}
