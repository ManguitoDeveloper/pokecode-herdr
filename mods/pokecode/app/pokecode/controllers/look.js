/** @import { PokeCode } from "../pokecode.js" */
import { shared, readTextFile, writeTextFile, setShared, appHome } from "herdr";
import {
  LOOK_SHARED_KEY,
  toggleMode,
  cycleStyle,
  chooseFrame as modelChooseFrame,
  toggleSound,
  saveLook,
  announceLook,
} from "../../../features/look/controllers/mode.js";
import { resolveFrames } from "../../../shared/theme/frame-kinds.js";
import { framedLook, draftOf } from "../../../features/start-menu/utils/frame-picker.js";
import { flatLook, keepTouched, noteTouched } from "../utils/held.js";
import { touch } from "./frame.js";
import { noteLook } from "./held-state.js";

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
  const before = shell.look;
  shell.look = {
    ...shell.look,
    mode: announced.mode,
    style: announced.style,
    frame: announced.frame,
    frames: resolveFrames(announced.frames),
  };
  noteLook(shell, before, shell.look);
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
    unread: Boolean(shell.lookTouched),
  };
}

/** @param {PokeCode} shell */
export async function publishLook(shell) {
  const deps = lookDeps(shell);
  shell.lookSeq = announceLook(shell.look, deps);
  await saveLook(shell.look, deps);
}

function withChanges(look, before, after) {
  const changed = new Set();
  noteTouched(changed, flatLook(before), flatLook(after));
  const merged = keepTouched(flatLook(look), flatLook(after), changed);
  return { ...look, ...merged, frame: merged.frames.ui };
}

/** @param {PokeCode} shell */
export function toggleLook(shell, kind, choice) {
  const deps = lookDeps(shell);
  const before = shell.look;
  shell.cx.spawn(async (task) => {
    const result = await LOOK_TOGGLES[kind](before, deps, choice);
    const arrived = deps.unread && !shell.lookTouched;
    shell.look = {
      ...withChanges(shell.look, before, result.look),
      mixed: result.mixed ?? shell.look.mixed,
    };
    noteLook(shell, before, result.look);
    if (arrived) await publishLook(shell);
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
