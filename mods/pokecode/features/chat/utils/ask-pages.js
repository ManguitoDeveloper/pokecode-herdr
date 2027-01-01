const questionsOf = (ask) => (Array.isArray(ask?.input?.questions) ? ask.input.questions : []);

const PAGE_STEPS = Object.freeze({ left: -1, right: 1, tab: 1, back: -1 });

const TYPING_KEYS = new Set(["left", "right", "tab"]);

const pageCount = (ask) => questionsOf(ask).length;

export const isPaged = (ask) => pageCount(ask) > 1;

const clamp = (ask, to) => Math.min(Math.max(0, to), Math.max(0, pageCount(ask) - 1));

export const pageOf = (state) => clamp(state.ask, state.page ?? 0);

export const onLastPage = (state) => pageOf(state) === Math.max(0, pageCount(state.ask) - 1);

export function isAnswered(form, q, otherText) {
  if (form.other[q] === true && otherText === "") return false;
  return (form.picks[q] ?? []).length > 0 || form.other[q] === true;
}

export const headersOf = (ask) =>
  questionsOf(ask).map((question, q) => question.header ?? `Question ${q + 1}`);

export function pageUi(ui, ask, to) {
  const page = clamp(ask, to);
  if (page === (ui.page ?? 0)) return ui;
  return { ...ui, page, index: 0 };
}

export function pickedUi(ui, ask, form, action) {
  const multi = questionsOf(ask)[action.q]?.multiSelect === true;
  const held = { ...ui, form };
  if (multi || action.type === "other") return held;
  return pageUi(held, ask, action.q + 1);
}

export function pageKeyAction(state, key, form) {
  const step = PAGE_STEPS[key];
  if (step === undefined || !isPaged(state.ask)) return undefined;
  const page = pageOf(state);
  const typing = form.other[page] === true && TYPING_KEYS.has(key);
  if (typing) return undefined;
  const to = clamp(state.ask, page + step);
  if (to === page) return null;
  return { type: "page", to };
}
