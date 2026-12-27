import { wantedOf } from "./batch.js";

const sample = (question) => ({
  question: question?.question,
  multi: question?.multiSelect === true,
  labels: (question?.options ?? []).map((option) => option.label),
  picks: [0],
  other: null,
  preview: (question?.options ?? []).some((option) => typeof option.preview === "string"),
});

export function drivable(questions) {
  if (!Array.isArray(questions)) return false;
  return wantedOf(questions.map(sample)) !== null;
}
