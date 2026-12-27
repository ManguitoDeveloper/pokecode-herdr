import { labelFits } from "./label-fit.js";
import { MAX_BATCH, ROLES, compact } from "./prompt.js";

const EXTRA_ROWS = /^(?:Type something\.|Chat about this)$/;
const BASH_FIELDS = ["command", "run_in_background", "dangerouslyDisableSandbox"];

function signature(item) {
  if (item.name === "Bash")
    return JSON.stringify(BASH_FIELDS.map((field) => item.input?.[field] ?? null));
  return JSON.stringify(item.input ?? null);
}

export function onlyOne(found) {
  const last = found.at(-1);
  if (found.every((item) => signature(item) === signature(last))) return last;
  return null;
}

const hasPreview = (question) =>
  (question.options ?? []).some((option) => typeof option.preview === "string" && option.preview);

const questionsOf = (item) => {
  const questions = item.input?.questions;
  if (item.name !== "AskUserQuestion" || !Array.isArray(questions)) return [];
  return questions;
};

function extraRows(prompt) {
  if (prompt.preview) return 0;
  return prompt.options.at(-1)?.role === ROLES.type ? 1 : 2;
}

function restFits(prompt, rest) {
  if (prompt.kind === "batch") return rest.length === extraRows(prompt);
  if (rest.length > 2) return false;
  return rest.every(
    (option, at) =>
      EXTRA_ROWS.test(option.label) ||
      option.role === ROLES.type ||
      (option.selected && at === rest.length - 2 && EXTRA_ROWS.test(rest[at + 1].label))
  );
}

function labelsFit(prompt, question) {
  const labels = (question.options ?? []).map((option) => option.label);
  return (
    labels.length >= 1 &&
    labels.every((label, at) => labelFits(prompt.options[at], label)) &&
    restFits(prompt, prompt.options.slice(labels.length)) &&
    hasPreview(question) === (prompt.preview === true) &&
    (prompt.kind !== "batch" || (question.multiSelect === true) === prompt.multi)
  );
}

function tabFits(tab, question) {
  const header = compact(question.header);
  const label = compact(tab.label);
  if (tab.truncated === true) return header.startsWith(label);
  return header === label;
}

function tabsFit(tabs, questions) {
  if (tabs.length === 0) return questions.length === 1;
  return tabs.length === questions.length && tabs.every((tab, at) => tabFits(tab, questions[at]));
}

function reviewFits(prompt, questions) {
  if (prompt.review.headed === true) return true;
  return prompt.review.answers.every((entry) =>
    questions.some((question) => compact(question.question).startsWith(compact(entry.question)))
  );
}

function pageQuestions(prompt, questions) {
  return questions.filter((question) => labelsFit(prompt, question));
}

function questionFits(prompt, question) {
  const shown = compact(prompt.question);
  const asked = compact(question.question);
  if (shown === "" || asked === "") return false;
  return asked.startsWith(shown) || shown.startsWith(asked);
}

function askFits(prompt, item) {
  const questions = questionsOf(item);
  if (prompt.kind === "question")
    return (
      questions.length === 1 &&
      questions[0].multiSelect !== true &&
      labelsFit(prompt, questions[0]) &&
      questionFits(prompt, questions[0])
    );
  if (questions.length < 1 || questions.length > MAX_BATCH) return false;
  if (!tabsFit(prompt.tabs, questions)) return false;
  if (prompt.page === "review") return reviewFits(prompt, questions);
  return pageQuestions(prompt, questions).length > 0;
}

function textFits(prompt, item) {
  const questions = questionsOf(item);
  if (prompt.page === "review") return reviewFits(prompt, questions);
  const shown = compact(prompt.question);
  return pageQuestions(prompt, questions).some((question) => compact(question.question) === shown);
}

export function askMatch(prompt, running) {
  const found = running.filter((item) => askFits(prompt, item));
  if (found.length === 0) return null;
  const only = onlyOne(found);
  if (only !== null) return only;
  const exact = found.filter((item) => textFits(prompt, item));
  if (exact.length === 0) return null;
  return onlyOne(exact);
}
