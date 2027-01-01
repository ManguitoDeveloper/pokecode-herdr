const fields = new WeakMap();
let current = null;

export function dropText(state) {
  if (state === undefined || current === state) current = null;
}

/**
 * @param {any} state
 * @param {{ changed?: ((focused: boolean, task: any) => void) | null, shown?: () => boolean }} [options]
 */
export function trackText(state, { changed = null, shown = () => true } = {}) {
  fields.set(state, shown);
  state.on("focus", (_event, task) => {
    current = state;
    changed?.(true, task);
  });
  state.on("blur", (_event, task) => {
    dropText(state);
    changed?.(false, task);
  });
}

export const textFocused = () => current !== null && fields.get(current)() === true;
