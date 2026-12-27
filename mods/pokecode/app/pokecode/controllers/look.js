/** @import { PokeCode } from "../pokecode.js" */
import { shared, readTextFile, writeTextFile, setShared, appHome } from "herdr";
import {
  LOOK_SHARED_KEY,
  toggleMode,
  cycleStyle,
  chooseFrame as modelChooseFrame,
  toggleSound,
} from "../../../features/look/controllers/mode.js";
import { resolveFrames } from "../../../shared/theme/frame-kinds.js";
import { framedLook, draftOf } from "../../../features/start-menu/utils/frame-picker.js";
import { touch } from "./frame.js";

const LOOK_TOGGLES = {
  mode: toggleMode,
  style: cycleStyle,
  frame: modelChooseFrame,
  sound: toggleSound,
};

/** @param {PokeCode} shell */
export function adoptLook(shell) {
  /** @type {any} */
  const announced = shared(LOOK_SHARED_KEY);
  if (!announced || announced.seq === shell.lookSeq) return;
  shell.lookSeq = announced.seq;
  shell.look = {
    ...shell.look,
    mode: announced.mode,
    style: announced.style,
    frame: announced.frame,
    frames: resolveFrames(announced.frames),
  };
  touch(shell);
}

/** @param {PokeCode} shell */
export function lookDeps(shell) {
  return {
    readText: readTextFile,
    writeText: writeTextFile,
    shared,
    setShared,
    theme: () => shell.game.theme(),
    sleep: (ms) => shell.cx.sleep(ms),
    readOnlyHerdr: shell.pokecode.readOnlyHerdr === true,
    base: shell.base,
    home: appHome(),
  };
}

/** @param {PokeCode} shell */
export function toggleLook(shell, kind, choice) {
  const deps = lookDeps(shell);
  shell.cx.spawn(async (task) => {
    const result = await LOOK_TOGGLES[kind](shell.look, deps, choice);
    shell.look = { ...result.look, mixed: result.mixed ?? shell.look.mixed };
    shell.lookSeq = shared(LOOK_SHARED_KEY)?.seq ?? shell.lookSeq;
    shell.syncChildren();
    task.notify();
  });
}

/** @param {PokeCode} shell */
export function shownLook(shell) {
  return framedLook(shell.look, draftOf(shell.menu));
}

/** @param {PokeCode} shell */
export function setReduced(shell, reduced) {
  if (shell.look === null || isReduced(shell) === reduced) return;
  shell.look = { ...shell.look, reduceMotion: reduced };
  touch(shell);
}

/** @param {PokeCode} shell */
export function isReduced(shell) {
  return shell.look?.reduceMotion === true;
}
