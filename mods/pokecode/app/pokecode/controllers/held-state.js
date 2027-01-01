/** @import { PokeCode } from "../pokecode.js" */
import { flatLook, flatUi, noteTouched } from "../utils/held.js";

/** @param {PokeCode} shell */
export function noteUi(shell) {
  const held = shell.uiHeld;
  if (!held) return;
  noteTouched(held.touched, flatUi(held.last), flatUi(shell.ui));
  if (held.touched.has("page")) held.touched.add("open");
  held.last = shell.ui;
}

/** @param {PokeCode} shell */
export function noteChoice(shell, ...keys) {
  for (const key of keys) shell.uiHeld?.touched.add(key);
}

/** @param {PokeCode} shell */
export function noteLook(shell, before, after) {
  if (shell.lookTouched) noteTouched(shell.lookTouched, flatLook(before), flatLook(after));
}
