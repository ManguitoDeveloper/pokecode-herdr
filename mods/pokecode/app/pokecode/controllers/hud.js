/** @import { PokeCode } from "../pokecode.js" */
import { OVERFLOW_PILL } from "../../../features/hud/hud.model.js";

/** @param {PokeCode} shell */
function setHud(shell, change) {
  const next = { ...shell.hud, ...change };
  if (next.hover === shell.hud.hover && next.press === shell.hud.press) return;
  shell.hud = next;
  shell.cx.notify();
}

/** @param {PokeCode} shell */
export function hoverIsland(shell, hovered) {
  shell.island.hover(hovered);
  if (hovered) shell.syncRadio(true);
}

/** @param {PokeCode} shell */
export function openRadioPage(shell) {
  shell.island.escape();
  shell.showPage("radio");
}

export function islandPill(plan, previewing) {
  const radio = plan.shown.find((entry) => entry.id === "radio");
  if (radio !== undefined) return radio;
  if (!previewing || !plan.overflow.includes("radio")) return null;
  return plan.shown.find((entry) => entry.id === OVERFLOW_PILL.id) ?? null;
}

/** @param {PokeCode} shell */
export function hudHover(shell, id, hovered) {
  if (hovered) return setHud(shell, { hover: id });
  if (shell.hud.hover === id) return setHud(shell, { hover: null, press: null });
  return undefined;
}

/** @param {PokeCode} shell */
export function hudPress(shell, id, pressed) {
  if (pressed) return setHud(shell, { press: id });
  if (shell.hud.press === id) return setHud(shell, { press: null });
  return undefined;
}

/** @param {PokeCode} shell */
export function noteZoom(shell, text) {
  shell.zoomToast.note(text);
}
