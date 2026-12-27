import { labelFits } from "./label-fit.js";
import { MAX_BATCH, ROLES, cleanText, collapse, compact } from "./prompt.js";

export const DIFFERENT = "The terminal shows a different question than the card";
export const CHANGED =
  "The terminal changed in a way the card did not expect, so nothing more was pressed";
export const LOST =
  "The terminal stopped showing this form, so nothing more was pressed. Finish it in the terminal";
export const INVALID = "These answers cannot be typed into the terminal";
const STUCK = "The review screen keeps showing different answers than the card";
export const TOO_LONG = "The answers took too many key presses, so they stopped";
export const MAX_MOVES = 90;
const MAX_LABELS = 7;

const PLACEHOLDER = /^Type something(?: else)?\.?$/;
const SUBMIT_ROW = /^Submit answers$/;

const asNumber = (a, b) => a - b;

const typed = (row) => (PLACEHOLDER.test(row.label) ? "" : row.label);

const holds = (row, text) => {
  if (!row.description) return typed(row) === text;
  return compact(`${row.label}${row.description}`) === compact(text);
};

const typeAt = (prompt) => prompt.options.findIndex((option) => option.role === ROLES.type);

const place = (prompt) => {
  if (prompt.onNext) return typeAt(prompt) + 0.5;
  return prompt.cursor;
};

const same = (prompt, fresh) =>
  fresh !== null && fresh.kind === "batch" && fresh.key === prompt.key;

const onQuestion = (prompt, fresh) =>
  same(prompt, fresh) && fresh.page === "question" && fresh.question === prompt.question;

const advanced = (prompt, fresh) =>
  same(prompt, fresh) && (fresh.page === "review" || fresh.question !== prompt.question);

const press = (keys, expect) => ({ keys, expect });

const paste = (text, expect) => ({ text, expect });

const partsOf = (entry) => [
  ...entry.picks.map((index) => entry.labels[index]),
  ...(entry.other === null ? [] : [entry.other]),
];

function entryOf(raw) {
  const question = collapse(raw?.question);
  const labels = Array.isArray(raw?.labels) ? raw.labels.map(collapse) : [];
  const picks = Array.isArray(raw?.picks)
    ? [...new Set(raw.picks)].filter(Number.isInteger).sort(asNumber)
    : [];
  const other = raw?.other === null || raw?.other === undefined ? null : cleanText(raw.other);
  const count = picks.length + (other === null ? 0 : 1);
  const preview = raw?.preview === true;
  const fits =
    labels.length >= 1 &&
    !(preview && (other !== null || raw.multi === true)) &&
    labels.length <= MAX_LABELS &&
    labels.every((label) => label !== "") &&
    picks.every((index) => index >= 0 && index < labels.length);
  const sound =
    question !== "" && fits && other !== "" && (raw?.multi === true ? count >= 1 : count === 1);
  if (!sound) return null;
  return { question, labels, picks, other, multi: raw.multi === true, preview };
}

export function wantedOf(batch) {
  if (!Array.isArray(batch) || batch.length < 1 || batch.length > MAX_BATCH) return null;
  const list = batch.map(entryOf);
  if (list.some((entry) => entry === null)) return null;
  if (new Set(list.map((entry) => entry.question)).size !== list.length) return null;
  return list;
}

function answerFor(review, entry, at) {
  if (review.headed === true) return review.answers[at];
  return review.answers.find((answer) => compact(answer.question) === compact(entry.question));
}

function reviewMatches(prompt, entry, at) {
  const found = answerFor(prompt.review, entry, at);
  if (found === undefined) return false;
  const parts = partsOf(entry);
  if (parts.some((part) => part.includes(", "))) return found.answer === parts.join(", ");
  const shown = found.answer.split(", ").sort();
  return shown.length === parts.length && [...parts].sort().every((part, at) => part === shown[at]);
}

function leave(prompt) {
  const here = place(prompt);
  return press(["up"], (fresh) => onQuestion(prompt, fresh) && place(fresh) < here);
}

const free = (prompt, move) => (prompt.editing ? leave(prompt) : move);

function submitOwn(prompt) {
  if (prompt.onNext) return { ...press(["enter"], () => false), final: true };
  return press(["right"], (fresh) => onQuestion(prompt, fresh) && fresh.onNext);
}

const chatless = (prompt) => typeAt(prompt) === prompt.options.length - 1;

function advance(prompt) {
  if (prompt.tabs.length === 0) return free(prompt, submitOwn(prompt));
  const key = prompt.onNext && chatless(prompt) ? "enter" : "right";
  return free(
    prompt,
    press([key], (fresh) => advanced(prompt, fresh))
  );
}

function flipped(prompt, index) {
  return (fresh) =>
    onQuestion(prompt, fresh) &&
    fresh.options.length === prompt.options.length &&
    fresh.options.every((row, at) => {
      if (at === index) return row.checked === (prompt.options[index].checked !== true);
      return row.checked === prompt.options[at].checked && row.label === prompt.options[at].label;
    });
}

const written = (prompt, entry) => (fresh) =>
  onQuestion(prompt, fresh) && holds(fresh.options[typeAt(prompt)], entry.other);

function textMove(prompt, entry, landed) {
  const target = typeAt(prompt);
  const here = place(prompt);
  if (here < target)
    return press(["down"], (fresh) => onQuestion(prompt, fresh) && place(fresh) === here + 1);
  if (here > target)
    return press(["up"], (fresh) => onQuestion(prompt, fresh) && place(fresh) < here);
  if (typed(prompt.options[target]) !== "")
    return press(
      ["ctrl+u"],
      (fresh) => onQuestion(prompt, fresh) && typed(fresh.options[target]) === ""
    );
  return paste(entry.other, landed);
}

const toggle = (prompt, index) =>
  free(prompt, press([String(prompt.options[index].n)], flipped(prompt, index)));

function multiMove(prompt, entry) {
  const wrong = entry.labels.findIndex(
    (_label, at) => (prompt.options[at].checked === true) !== entry.picks.includes(at)
  );
  if (wrong !== -1) return toggle(prompt, wrong);
  const target = typeAt(prompt);
  const row = prompt.options[target];
  if (entry.other !== null && !holds(row, entry.other))
    return textMove(prompt, entry, written(prompt, entry));
  if ((row.checked === true) !== (entry.other !== null)) return toggle(prompt, target);
  return advance(prompt);
}

function singleMove(prompt, entry) {
  const target = typeAt(prompt);
  const row = prompt.options[target];
  const landed = (fresh) => advanced(prompt, fresh);
  if (entry.other === null) {
    const pick = prompt.options[entry.picks[0]];
    if (pick.chosen === true && row.chosen !== true) return advance(prompt);
    return free(prompt, press([String(pick.n)], landed));
  }
  if (row.chosen === true && holds(row, entry.other)) return advance(prompt);
  if (place(prompt) < target && typed(row) === "")
    return free(
      prompt,
      press([String(row.n)], (fresh) => onQuestion(prompt, fresh) && place(fresh) === target)
    );
  return textMove(prompt, entry, landed);
}

function shapeFits(prompt, entry) {
  const labelled = entry.labels.every((label, index) => labelFits(prompt.options[index], label));
  const extra = entry.preview ? 0 : prompt.options.length - typeAt(prompt);
  return (
    labelled &&
    prompt.options.length === entry.labels.length + extra &&
    prompt.multi === entry.multi &&
    (prompt.preview === true) === entry.preview
  );
}

function previewMove(prompt, entry) {
  const target = entry.picks[0];
  const here = prompt.cursor;
  if (prompt.options[target].chosen === true && prompt.options[here]?.chosen !== true)
    return advance(prompt);
  if (here < target)
    return press(["down"], (fresh) => onQuestion(prompt, fresh) && fresh.cursor === here + 1);
  if (here > target)
    return press(["up"], (fresh) => onQuestion(prompt, fresh) && fresh.cursor === here - 1);
  return press(["enter"], (fresh) => advanced(prompt, fresh));
}

function questionMove(prompt, wanted, memory) {
  const at = wanted.findIndex((entry) => compact(entry.question) === compact(prompt.question));
  if (at === -1) return { stop: DIFFERENT };
  const entry = wanted[at];
  if (!shapeFits(prompt, entry)) return { stop: DIFFERENT };
  if (memory.target !== null && at > memory.target)
    return free(
      prompt,
      press(
        ["left"],
        (fresh) =>
          same(prompt, fresh) && fresh.page === "question" && fresh.question !== prompt.question
      )
    );
  if (memory.target !== null && at < memory.target) return advance(prompt);
  memory.target = null;
  if (entry.preview) return previewMove(prompt, entry);
  if (entry.multi) return multiMove(prompt, entry);
  return singleMove(prompt, entry);
}

function reviewMove(prompt, wanted, memory) {
  if (prompt.review.answers.length !== wanted.length) return { stop: DIFFERENT };
  const wrong = wanted.findIndex((entry, at) => !reviewMatches(prompt, entry, at));
  if (wrong !== -1) {
    memory.reviews += 1;
    if (memory.reviews > 2) return { stop: STUCK };
    memory.target = wrong;
    return press(["left"], (fresh) => same(prompt, fresh) && fresh.page === "question");
  }
  if (!SUBMIT_ROW.test(prompt.options[0]?.label ?? "")) return { stop: DIFFERENT };
  if (prompt.review.headed === true) return { ...press(["1"], () => false), final: true };
  if (prompt.cursor > 0)
    return press(
      ["up"],
      (fresh) => same(prompt, fresh) && fresh.page === "review" && fresh.cursor < prompt.cursor
    );
  if (prompt.cursor < 0) return { stop: CHANGED };
  return { ...press(["enter"], () => false), final: true };
}

export const freshMemory = () => ({ target: 0, reviews: 0 });

export function nextMove(prompt, wanted, memory) {
  if (prompt.kind !== "batch") return { stop: DIFFERENT };
  if (prompt.page === "review") return reviewMove(prompt, wanted, memory);
  return questionMove(prompt, wanted, memory);
}
