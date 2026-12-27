import { soundKey } from "../../../shared/assets/assets.js";
import {
  COALESCE_MS,
  COOLDOWN_MS,
  DEFAULT_COOLDOWN_MS,
  UI_MAX_VOICES,
  UI_PAIR_MS,
  UI_RETRIGGER_MS,
  parseSounds,
  pickCue,
  soundFile,
} from "../sounds.model.js";
import {
  BUSY_OVERRIDE_PRIORITY,
  SOUND_EVENTS,
} from "../../../shared/constants/sound-events.constants.js";

const msOf = (manifest, file) => {
  const ms = manifest?.files?.[soundKey(file)]?.ms;
  if (Number.isFinite(ms) && ms > 0) return ms;
  return 0;
};

export function createSoundBus({ play, now, timer, gates, read }) {
  const listeners = [];
  const lastPlayed = {};
  let batch = [];
  let pending = false;
  let busyUntil = 0;
  let playing = null;
  let uiVoices = [];

  const gatesOpen = () => gates.herdr() === true && gates.pokecode() === true;

  const mayPlayHook = (event, at) => {
    if (at < busyUntil) {
      const priority = SOUND_EVENTS[event].priority;
      if (priority < BUSY_OVERRIDE_PRIORITY || priority <= SOUND_EVENTS[playing].priority)
        return false;
    }
    const since = at - (lastPlayed[event] ?? -Infinity);
    return since >= (COOLDOWN_MS[event] ?? DEFAULT_COOLDOWN_MS);
  };

  const mayPlayUi = (event, at) => {
    if (at - (lastPlayed[event] ?? -Infinity) < UI_RETRIGGER_MS) return false;
    const pair = SOUND_EVENTS[event].pair;
    if (pair !== undefined && at - (lastPlayed[pair] ?? -Infinity) < UI_PAIR_MS) return false;
    uiVoices = uiVoices.filter((end) => end > at);
    return uiVoices.length < UI_MAX_VOICES;
  };

  const mayPlay = (event, at) => {
    if (SOUND_EVENTS[event].instant === true) return mayPlayUi(event, at);
    return mayPlayHook(event, at);
  };

  const attempt = (events) => {
    if (!gatesOpen()) return;
    const { sounds, manifest } = read();
    const overrides = parseSounds(sounds ?? "");
    const top = pickCue(events.filter((event) => soundFile(event, overrides, manifest) !== null));
    if (top === null) return;
    const at = now();
    if (!mayPlay(top, at)) return;
    const file = soundFile(top, overrides, manifest);
    const ms = msOf(manifest, file);
    lastPlayed[top] = at;
    if (SOUND_EVENTS[top].instant === true) {
      uiVoices.push(at + ms);
    } else {
      busyUntil = at + ms;
      playing = top;
    }
    play(file);
    for (const listener of listeners) listener({ event: top, file, ms });
  };

  const flush = () => {
    pending = false;
    const events = batch;
    batch = [];
    attempt(events);
  };

  return {
    cue(event) {
      if (!Object.hasOwn(SOUND_EVENTS, event)) return;
      if (SOUND_EVENTS[event].instant === true) {
        attempt([event]);
        return;
      }
      batch.push(event);
      if (pending) return;
      pending = true;
      timer(flush, COALESCE_MS);
    },
    onPlay(listener) {
      listeners.push(listener);
    },
    busyUntil: () => busyUntil,
  };
}
