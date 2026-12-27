import { stripHidden } from "../../../../shared/utils/file-names.js";

export const MAX_MS = 300000;
export const PRESS_GUARD_MS = 400;
export const SILENT_DB = -80;
export const QUIET_DB = -30;
const QUIET_MAX_WORDS = 3;
export const WAV_HEADER_BYTES = 44;
export const MIN_CLIP_MS = 300;
export const WAV_BYTES_PER_MS = 32;
export const TOOLTIP = "Talk to Claude";
export const TOOLTIP_RECORDING = "Stop recording (Esc cancels)";
export const TOOLTIP_BUSY = "Writing down what you said";
export const PERMISSION_NOTICE =
  "Allow microphone access in System Settings → Privacy & Security → Microphone";
export const MISSING_NOTICE = "Voice typing is not set up on this Mac";
export const NOTHING_HEARD_NOTICE = "No speech heard, so nothing was inserted";
export const FAILED_NOTICE = "Voice typing failed, try again";

export const IDLE = Object.freeze({ phase: "idle" });

const NOTICE_OF = {
  permission: PERMISSION_NOTICE,
  missing: MISSING_NOTICE,
  empty: NOTHING_HEARD_NOTICE,
  failed: FAILED_NOTICE,
};

const BRACKETED = /\[[^\]]*\]/g;
const PARENTHESIZED = /^\([^)]*\)$/;
const SPACES = /\s+/g;
const ENDS_SPACE = /\s$/;
const STARTS_SPACE = /^\s/;
const PEAK = /max_volume:\s*(-?[\d.]+) dB/;
const LEVEL = /lavfi\.astats\.Overall\.RMS_level=(-?inf|nan|-?[\d.]+)/gi;
const IO_ERROR = /input\/output error|not authorized|not permitted|permission|denied/i;

export function noticeOf(reason) {
  return NOTICE_OF[reason] ?? FAILED_NOTICE;
}

export function clockText(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const rest = String(seconds % 60).padStart(2, "0");
  return `${Math.floor(seconds / 60)}:${rest}`;
}

export function spokenText(raw) {
  if (typeof raw !== "string") return "";
  const text = stripHidden(raw.replace(SPACES, " "))
    .replace(BRACKETED, " ")
    .replace(SPACES, " ")
    .trim();
  if (PARENTHESIZED.test(text)) return "";
  return text;
}

export function spokenInsert(value, range, text) {
  const before = value.slice(0, range.start);
  const after = value.slice(range.end);
  const lead = before !== "" && !ENDS_SPACE.test(before) ? " " : "";
  const tail = after !== "" && !STARTS_SPACE.test(after) ? " " : "";
  return `${lead}${text}${tail}`;
}

export function recordFailure({ code, stderr }) {
  if (code === 0) return null;
  if (IO_ERROR.test(String(stderr))) return "permission";
  return "failed";
}

export function peakOf(stderr) {
  const found = PEAK.exec(String(stderr));
  if (found === null) return null;
  return Number.parseFloat(found[1]);
}

export function levelOf(text) {
  const found = [...String(text ?? "").matchAll(LEVEL)].at(-1);
  if (found === undefined) return null;
  if (/inf/i.test(found[1])) return SILENT_DB;
  const db = Number.parseFloat(found[1]);
  if (!Number.isFinite(db)) return null;
  return Math.max(SILENT_DB, db);
}

export function clipVerdict({ bytes, peakDb }) {
  if (bytes === null || bytes <= WAV_HEADER_BYTES || peakDb === null) return "empty";
  if (peakDb <= SILENT_DB && bytes - WAV_HEADER_BYTES < MIN_CLIP_MS * WAV_BYTES_PER_MS)
    return "empty";
  if (peakDb <= SILENT_DB) return "permission";
  if (peakDb < QUIET_DB) return "quiet";
  return "loud";
}

export function sizeOf(stdout) {
  const bytes = Number.parseInt(String(stdout).trim(), 10);
  if (!Number.isSafeInteger(bytes) || bytes < 0) return null;
  return bytes;
}

export function isPhantom({ quiet, text }) {
  if (!quiet) return false;
  return (
    spokenText(text)
      .split(" ")
      .filter((word) => word !== "").length <= QUIET_MAX_WORDS
  );
}

export function isActive(state) {
  return state.phase !== "idle";
}

export function elapsedOf(state, now) {
  if (state.phase !== "recording") return 0;
  return now - state.startedAt;
}

export function pillKind({ state, disabled }) {
  if (state.phase === "recording") return "recording";
  if (state.phase === "transcribing") return "busy";
  if (disabled) return "disabled";
  return "idle";
}

const STOP = (state) => ({
  state: { phase: "transcribing", id: state.id },
  effects: [{ type: "stop", id: state.id }],
});
const NOTHING = (state) => ({ state, effects: [] });
const NOTICE = (reason) => ({ state: IDLE, effects: [{ type: "notice", text: noticeOf(reason) }] });
const DISCARD = (state) => ({ state: IDLE, effects: [{ type: "discard", id: state.id }] });

const STEPS = {
  idle: {
    press: (_state, event) => ({
      state: { phase: "recording", id: event.id, startedAt: event.now },
      effects: [{ type: "start", id: event.id }],
    }),
  },
  recording: {
    press: (state, event) => {
      if (event.now - state.startedAt < PRESS_GUARD_MS) return NOTHING(state);
      return STOP(state);
    },
    tick: (state, event) => {
      if (event.now - state.startedAt < MAX_MS) return NOTHING(state);
      return STOP(state);
    },
    cancel: DISCARD,
    recorded: (state, event) => {
      if (event.id !== state.id) return NOTHING(state);
      if (event.ok)
        return {
          state: { phase: "transcribing", id: state.id },
          effects: [{ type: "transcribe", id: state.id }],
        };
      return NOTICE(event.reason);
    },
  },
  transcribing: {
    cancel: DISCARD,
    recorded: (state, event) => {
      if (event.id !== state.id) return NOTHING(state);
      if (event.ok) return { state, effects: [{ type: "transcribe", id: state.id }] };
      return NOTICE(event.reason);
    },
    transcribed: (state, event) => {
      if (event.id !== state.id) return NOTHING(state);
      const text = spokenText(event.text);
      if (text === "") return NOTICE("empty");
      return { state: IDLE, effects: [{ type: "insert", text }] };
    },
    failed: (state, event) => {
      if (event.id !== state.id) return NOTHING(state);
      return NOTICE(event.reason);
    },
  },
};

export function reduce(state, event) {
  const step = STEPS[state.phase]?.[event.type];
  if (step === undefined) return NOTHING(state);
  return step(state, event);
}
