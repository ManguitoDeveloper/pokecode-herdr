/** @import PokeCodeView from "../view.js" */
import * as fs from "fs/promises";
import { readTextFile, setShared, shared } from "herdr";
import { exec } from "../../../shared/lib/io/commands.js";
import {
  createLevels,
  levelOptions,
  statWith,
} from "../../../features/field/controllers/levels.js";
import { touchWith } from "../../../features/field/controllers/level-upkeep.js";
import { note } from "./pulse.js";

const LOST_GAP_MS = 600_000;
const CLEANUPS_KEY = "pokecode.cleanups";

const cleanups = {
  count: () => Number(shared(CLEANUPS_KEY) ?? 0),
  add: () => setShared(CLEANUPS_KEY, cleanups.count() + 1),
};

/** @param {PokeCodeView} view */
function lostWriter(view) {
  const last = new Map();
  return (reason) => {
    const now = view.clock.now();
    if (now - (last.get(reason) ?? -Infinity) < LOST_GAP_MS) return;
    last.set(reason, now);
    note(view, "picture", { reason });
  };
}

/** @param {PokeCodeView} view */
export function openLevels(view, base, zoom) {
  view.levels = createLevels({
    ...levelOptions(zoom),
    base,
    exec,
    stat: statWith(exec),
    exists: (path) => fs.exists(path),
    readText: (path) => readTextFile(path),
    mark: touchWith(exec),
    cleanups,
    onLost: lostWriter(view),
    onReady: () => view.host.notify(),
  });
  view.levels.prune();
}
