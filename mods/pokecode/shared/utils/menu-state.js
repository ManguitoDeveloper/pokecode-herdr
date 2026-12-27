const STEP_BY_KEY = { up: -1, down: 1 };

export function openMenu(at, items) {
  if (items.length === 0) return null;
  return { at, items, index: 0 };
}

export function menuKeyStep(menu, event) {
  const key = event.keystroke ?? event.key;
  if (key === "escape") return { handled: true, next: null, pick: null };
  if (key === "enter") return { handled: true, next: null, pick: menu.items[menu.index] ?? null };
  const step = STEP_BY_KEY[key];
  if (step === undefined) return { handled: false, next: menu, pick: null };
  const count = menu.items.length;
  const index = (((menu.index + step) % count) + count) % count;
  return { handled: true, next: { ...menu, index }, pick: null };
}
