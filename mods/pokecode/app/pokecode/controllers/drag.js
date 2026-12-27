/** @import { PokeCode } from "../pokecode.js" */
import { PHASE } from "../../components/drag/drag.model.js";

/** @param {PokeCode} shell */
export function dragProps(shell) {
  return {
    drag: shell.dragHub.state(),
    targets: shell.dragHub.targets(),
    look: shell.look,
    size: shell.sizeOf(),
  };
}

/** @param {PokeCode} shell */
export function dragChanged(shell, state) {
  shell.dragLayer?.set_props(dragProps(shell));
  const shown = state.phase === PHASE.active;
  if (shown === shell.dragShown) return;
  shell.dragShown = shown;
  shell.cx.notify();
}

/** @param {PokeCode} shell */
export function dragMove(shell, event) {
  return shell.dragHub.move({
    position: event.position,
    local: event.local_position ?? event.position,
  });
}

/** @param {PokeCode} shell */
export function dragRelease(shell, event) {
  return shell.dragHub.release(event.local_position ?? event.position);
}

/** @param {PokeCode} shell */
export function dragCancel(shell) {
  return shell.dragHub.cancel();
}

/** @param {PokeCode} shell */
export function dropRefs(shell, refs) {
  shell.benchBridge.attach?.(refs, { focus: true });
}
