/** @import { PokeCode } from "../pokecode.js" */
import { menuKeyStep, openMenu } from "../../../shared/utils/menu-state.js";
import { COMMANDS, START_ACTIONS } from "../pokecode.registry.js";
import { pillMenu } from "../utils/pill-menu.js";
import { openRadioPage } from "./hud.js";

export const HUD_RUNNERS = { radioPage: openRadioPage };

const RUN_BY_VIA = {
  command: (shell, key) => COMMANDS[key]?.(shell),
  start: (shell, key) => START_ACTIONS[key]?.(shell),
  hud: (shell, key) => HUD_RUNNERS[key]?.(shell),
  radio: (shell, key) => shell.radioHandlers[key]?.(),
};

/** @param {PokeCode} shell */
export function openPillMenu(shell, pill, at) {
  const items = pillMenu(pill, shell.look).map((item) => ({
    ...item,
    run: () => RUN_BY_VIA[item.via](shell, item.key),
  }));
  shell.pillMenu = openMenu(at, items);
  if (shell.pillMenu === null) return;
  shell.pillMenuFocus.focus();
  shell.cx.notify();
}

/** @param {PokeCode} shell */
export function pickPillMenu(shell, item) {
  shell.pillMenu = null;
  item.run();
  shell.cx.notify();
}

/** @param {PokeCode} shell */
export function keyPillMenu(shell, event, cx) {
  const step = menuKeyStep(shell.pillMenu, event);
  if (!step.handled) return;
  cx.stop_propagation();
  shell.pillMenu = step.next;
  step.pick?.run();
  shell.cx.notify();
}

/** @param {PokeCode} shell */
export function dismissPillMenu(shell) {
  if (shell.pillMenu === null) return;
  shell.pillMenu = null;
  shell.cx.notify();
}
