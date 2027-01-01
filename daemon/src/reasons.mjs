export const REASONS = Object.freeze([
  "too_many",
  "elsewhere",
  "trust",
  "signed_out",
  "api_key",
  "claude_start",
  "claude_stopped",
  "sdk_missing",
  "turn_lost",
]);

export const HANDBACKS = Object.freeze([
  "away",
  "closed",
  "shown",
  "timeout",
  "full",
  "invalid",
  "too_large",
  "ignored",
  "withdrawn",
  "stopping",
  "gone",
]);

export const REASON_BY_NOTICE_KIND = Object.freeze({
  trust_needed: "trust",
  api_key: "api_key",
  signed_out: "signed_out",
  claude_stopped: "claude_stopped",
});

const SIGNED_OUT = /log(ged)?[- ]?in|\/login|authenticat|unauthori[sz]ed|oauth|credential/i;

export const startFailure = (message) => (SIGNED_OUT.test(message) ? "signed_out" : "claude_start");
