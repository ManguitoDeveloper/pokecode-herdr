/** @import { Composer } from "../composer.js" */
import { home, readTextFile } from "herdr";
import { exec } from "../../../shared/lib/io/commands.js";
import { expandHome } from "../../../shared/theme/tokens.js";
import { VoiceControl } from "../components/voice/voice.js";
import { spokenInsert } from "../components/voice/voice.model.js";
import { SCRATCH_DIR, VOICE_DIR, createRunner } from "../components/voice/controllers/runner.js";
import { rangeOf } from "../utils/edits.js";
import { remember } from "./draft.js";
import { syncTrigger } from "./popup-link.js";

/** @param {Composer} composer */
export function insertSpoken(composer, text, cx) {
  const value = composer.state.value();
  const range = rangeOf(composer.state) ?? { start: value.length, end: value.length };
  composer.state.replace(spokenInsert(value, range, text));
  remember(composer);
  syncTrigger(composer, cx);
  composer.state.focus();
  cx.notify();
}

/** @param {Composer} composer */
export function voiceNotice(composer, text) {
  composer.error = text;
  composer.markDirty();
}

/** @param {Composer} composer */
export function makeVoice(composer) {
  return new VoiceControl({
    makeRunner: () =>
      composer.props.voiceRunner ??
      createRunner({
        exec,
        readText: readTextFile,
        dir: expandHome(SCRATCH_DIR, home()),
        voiceDir: expandHome(VOICE_DIR, home()),
      }),
    onInsert: (text, cx) => insertSpoken(composer, text, cx),
    onNotice: (text) => voiceNotice(composer, text),
  });
}
