import { messageOf } from "../../../utils/edits.js";

const CHOOSABLE = /^[A-Za-z0-9 .-]+$/;
export const PICK_THERE = "Choose this one in the Antigravity terminal";
const SIGN_IN = "Check that you are signed in, in the Antigravity terminal";

const FAILURE_BY_REASON = Object.freeze({
  not_found: "Antigravity was not found on this computer",
  timeout: "Antigravity took too long to answer. Try again",
});

export function agyModels(models) {
  return models.map((model) => ({
    ...model,
    value: model.displayName,
    ...(!CHOOSABLE.test(model.displayName) && { disabled: PICK_THERE }),
  }));
}

export function failureOf(kind, harness, error) {
  if (!harness || kind !== "model") return messageOf(error);
  return FAILURE_BY_REASON[error?.reason] ?? `Antigravity did not list its models. ${SIGN_IN}`;
}
