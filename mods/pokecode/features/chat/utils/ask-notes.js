import { MAX_NOTES } from "../chat.constants.js";

const text = (value) => (typeof value === "string" && value !== "" ? value : null);

export const hasPreview = (question) =>
  (question.options ?? []).some((option) => text(option.preview) !== null);

function noteOf(value) {
  return String(value ?? "")
    .trim()
    .slice(0, MAX_NOTES);
}

export function annotationsOf(questions, picks, notes) {
  const entries = questions.flatMap((question, q) => {
    const preview = text(question.options?.[(picks[q] ?? [])[0]]?.preview);
    const note = noteOf(notes[q]);
    if (preview === null && note === "") return [];
    return [
      [
        question.question,
        { ...(preview === null ? {} : { preview }), ...(note === "" ? {} : { notes: note }) },
      ],
    ];
  });
  return Object.fromEntries(entries);
}
