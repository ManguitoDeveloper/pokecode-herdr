export const POPUP_CONTEXT = "ComposerPopup";

export const POPUP_CHORDS = ["up", "down", "ctrl-p", "ctrl-n", "enter", "tab", "escape"];

const SCOPES = [`${POPUP_CONTEXT} > Input`, POPUP_CONTEXT];
const NO_MODIFIERS = { shift: false, platform: false, control: false, alt: false, function: false };
const bound = { done: false, error: null };

export const popupAction = (chord) => `composer.popup.${chord}`;

export function popupBindings() {
  return SCOPES.flatMap((context) =>
    POPUP_CHORDS.map((keystroke) => ({ keystroke, action: popupAction(keystroke), context }))
  );
}

export function chordEvent(chord) {
  return {
    key: chord,
    keystroke: chord,
    modifiers: { ...NO_MODIFIERS, control: chord.startsWith("ctrl-") },
  };
}

export function bindPopupKeys(cx) {
  if (bound.done) return bound.error;
  bound.done = true;
  try {
    cx.bind_keys(popupBindings());
  } catch (error) {
    bound.error = String(error?.message ?? error);
  }
  return bound.error;
}

export function resetPopupKeys() {
  bound.done = false;
  bound.error = null;
}
