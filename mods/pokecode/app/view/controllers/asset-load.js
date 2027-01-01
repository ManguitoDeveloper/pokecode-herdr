/** @import PokeCodeView from "../view.js" */
import { errorOf } from "../../../shared/lib/io/pulse-record.js";
import { loadAssets } from "./load.js";
import { note } from "./pulse.js";
import { createRetriedLoad } from "./retried-load.js";

const QUICK_RETRIES = 4;
const LOAD_LIMIT_MS = 15_000;

/**
 * @param {PokeCodeView} view
 * @param {{ error: unknown } | null} thrown
 * @param {Set<string>} noted
 */
function record(view, thrown, noted) {
  const kind = thrown === null ? "late" : "error";
  if (noted.has(kind)) return;
  noted.add(kind);
  if (thrown === null) return note(view, "late");
  console.error(thrown.error);
  note(view, "error", errorOf(thrown.error));
}

/** @param {PokeCodeView} view */
export function createAssetLoad(view, loaded = () => {}) {
  const noted = new Set();
  return createRetriedLoad(view, {
    limitMs: LOAD_LIMIT_MS,
    run: (failures, _cx, current) => {
      const settled = failures >= QUICK_RETRIES;
      return loadAssets(view, { settled, current });
    },
    done: loaded,
    failed: (thrown) => {
      view.config = null;
      view.maps = null;
      record(view, thrown, noted);
    },
    again: (cx) => {
      cx.notify();
      view.pc?.syncChildren();
    },
  });
}
