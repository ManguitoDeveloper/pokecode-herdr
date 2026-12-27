export const BENCH_CONTEXT = "Bench";

export const BENCH_CHORDS = Object.freeze({
  "cmd-w": "closetab",
  "cmd-s": "save",
  "cmd-p": "goto",
  "cmd-f": "find",
  "cmd-\\": "split-right",
  "cmd-shift-\\": "split-down",
  "cmd-1": "group-1",
  "cmd-2": "group-2",
  "cmd-3": "group-3",
  "cmd-shift-[": "tab-prev",
  "cmd-shift-]": "tab-next",
  "cmd-alt-[": "view-prev",
  "cmd-alt-]": "view-next",
  "cmd-e": "sidebar",
});

const SCOPES = ["Editor", "Input", "Textarea"].map((inner) => `${BENCH_CONTEXT} > ${inner}`);
const bound = { done: false, error: null };

export const benchAction = (key) => `bench.key.${key}`;

/** @public */
export function benchBindings() {
  return SCOPES.flatMap((context) =>
    Object.entries(BENCH_CHORDS).map(([keystroke, key]) => ({
      keystroke,
      action: benchAction(key),
      context,
    }))
  );
}

export function bindBenchKeys(cx) {
  if (bound.done) return bound.error;
  bound.done = true;
  try {
    cx.bind_keys(benchBindings());
  } catch (error) {
    bound.error = String(error?.message ?? error);
  }
  return bound.error;
}

/** @public */
export function resetBenchKeys() {
  bound.done = false;
  bound.error = null;
}
