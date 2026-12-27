import { createTextFile } from "./controllers/file.js";
import {
  advanceQueue,
  countMatches,
  currentOf,
  duckFor,
  duckedVolume,
  emptyFilter,
  emptyQueue,
  filterLabel,
  followAvailability,
  followIds,
  followPlayed,
  followSongEnded,
  followTick,
  initialFollow,
  matchingIds,
  mergeDuck,
  normalizeFilter,
  peekQueue,
  rebuildQueue,
  retreatQueue,
  startQueue,
  toggleAlbum,
  toggleCategory,
  toggleGeneration,
} from "./radio.model.js";

const STATE_VERSION = 3;
const STATE_FILE = "state.json";
export const DEFAULT_VOLUME = 0.4;
const VOLUME_STEP = 0.1;
const VOLUME_FADE_MS = 100;
const DUCK_DOWN_MS = 150;
const DUCK_UP_MS = 400;
export const RESUME_WINDOW_MS = 120000;
const PULSE_MS = 5000;
export const MAX_FAILURES = 3;
const MAX_STALE_RESTARTS = 3;

const clampVolume = (value) => Math.min(1, Math.max(0, Math.round(value * 10) / 10));
const strings = (value) =>
  Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
const seconds = (value) => (Number.isFinite(value) && value > 0 ? value : 0);
const volumeOf = (value) => (Number.isFinite(value) ? clampVolume(value) : DEFAULT_VOLUME);
const MODES = Object.freeze({ follow: "follow", filter: "filter" });
const TOGGLES = Object.freeze({
  generation: toggleGeneration,
  album: toggleAlbum,
  category: toggleCategory,
});

export function parseState(text) {
  try {
    const parsed = JSON.parse(String(text ?? ""));
    if (parsed?.v !== STATE_VERSION) return null;
    return {
      mode: MODES[parsed.mode] ?? "filter",
      filter: {
        generations: strings(parsed.filter?.generations),
        albums: strings(parsed.filter?.albums),
        categories: strings(parsed.filter?.categories),
      },
      volume: volumeOf(parsed.volume),
      shuffle: parsed.shuffle === true,
      playing: parsed.playing === true,
      song: typeof parsed.song === "string" ? parsed.song : null,
      launch: typeof parsed.launch === "string" ? parsed.launch : null,
      position: seconds(parsed.position),
      savedAt: seconds(parsed.savedAt),
    };
  } catch {
    return null;
  }
}

const REPORT_SLACK_S = 2;

const reportedPosition = (saved, last) => {
  const elapsed = (last.at - saved.savedAt) / 1000;
  if (elapsed < 0 || last.position < saved.position) return saved.position;
  if (last.position > saved.position + elapsed + REPORT_SLACK_S) return saved.position;
  return last.position;
};

export function createRadio({
  library,
  player,
  map,
  readTextFile,
  writeTextFile,
  stateDir,
  now,
  after,
  random,
  sounds,
  launch = null,
  silent = false,
}) {
  const textFile = createTextFile({
    path: `${stateDir}/${STATE_FILE}`,
    readTextFile,
    writeTextFile,
  });
  const listeners = new Set();
  let snap = library.snapshot();
  let paths = new Map();
  let mode = "filter";
  let filter = emptyFilter();
  let volume = DEFAULT_VOLUME;
  let shuffle = false;
  let queue = emptyQueue();
  let follow = initialFollow();
  let current = null;
  let state = "stopped";
  let muted = false;
  let resumeOnUnmute = false;
  let failures = 0;
  let staleRestarts = 0;
  let message = null;
  let notice = null;
  let position = 0;
  let token = 0;
  let duck = null;
  let cancelDuck = null;
  let cancelPulse = null;
  let started = false;
  let whenReady = null;
  let saving = Promise.resolve();

  const reindex = () => {
    paths = new Map(snap.entries.map((entry) => [entry.rel, entry.path]));
  };
  reindex();

  const songOf = (id) => snap.songs.find((song) => song.id === id) ?? null;
  const poolIds = () => {
    if (mode === "follow") return followIds(snap, filter, follow.phase, map, follow.battleSub);
    return matchingIds(snap, filter, map);
  };
  const levelNow = () => {
    if (silent) return 0;
    return duckedVolume(volume, duck, now());
  };

  const nextId = () => {
    if (mode === "follow" && follow.phase === "victory")
      return peekQueue(emptyQueue(), { ids: followIds(snap, filter, "idle", map), shuffle });
    return peekQueue(queue, { ids: poolIds(), shuffle });
  };

  const nextOf = () => {
    if (current === null) return null;
    const id = nextId();
    if (id === null || id === current) return null;
    return songOf(id);
  };

  const view = () => {
    const song = songOf(current);
    const album =
      song === null ? null : (snap.albums.find((item) => item.key === song.albumKey) ?? null);
    const cover = album?.cover ?? null;
    return {
      mode,
      filter,
      volume,
      shuffle,
      state,
      muted,
      song,
      next: nextOf(),
      album,
      thumb: cover === null ? null : library.thumbPath(cover),
      label: filterLabel({
        mode,
        filter,
        library: snap,
        map,
        follow: mode === "follow" ? follow.phase : null,
      }),
      matching: countMatches(snap, filter),
      follow: { phase: follow.phase, ...followAvailability(snap, filter, map) },
      message,
      notice,
      library: snap,
    };
  };

  const emit = () => {
    const next = view();
    for (const listener of listeners) listener(next);
  };

  const persist = () => {
    saving = saving.then(async () => {
      const live = state === "stopped" ? null : await player.status();
      if (live !== null) position = live.position;
      const playing = state === "playing" || resumeOnUnmute;
      const text = `${JSON.stringify({ v: STATE_VERSION, mode, filter, volume, shuffle, playing, song: current, launch, position, savedAt: now() })}\n`;
      await textFile.write(text);
    });
    return saving;
  };

  const stopPulse = () => {
    if (cancelPulse === null) return;
    cancelPulse();
    cancelPulse = null;
  };

  const pulse = () => {
    stopPulse();
    cancelPulse = after(PULSE_MS, () => {
      cancelPulse = null;
      if (state === "stopped") return;
      persist();
      pulse();
    });
  };

  const ensureLibrary = () => {
    if (started) return;
    started = true;
    library.start();
  };

  const begin = (id, startAt = 0, paused = false) => {
    const file = paths.get(id);
    if (file === undefined) return false;
    token += 1;
    const mine = token;
    const hold = paused || muted;
    resumeOnUnmute = muted && !paused;
    current = id;
    follow = followPlayed(follow, songOf(id));
    position = startAt;
    state = "playing";
    if (hold) state = "paused";
    player
      .start({ file, startAt, paused: hold, volume: levelNow() })
      .then((outcome) => settled(mine, outcome));
    pulse();
    persist();
    emit();
    return true;
  };

  const halt = (reason = null) => {
    state = "stopped";
    message = reason;
    stopPulse();
    persist();
    emit();
  };

  const fresh = () => {
    queue = startQueue({ ids: poolIds(), current: null, shuffle, random, history: queue.history });
    return currentOf(queue);
  };

  const startFresh = () => {
    const id = fresh();
    if (id === null) {
      emit();
      return;
    }
    begin(id);
  };

  const advance = () => {
    const ended = followSongEnded(follow, now());
    if (mode === "follow" && ended.change === "idle") {
      follow = ended.follow;
      startFresh();
      return;
    }
    const next = advanceQueue(queue, { ids: poolIds(), shuffle, random });
    queue = next.queue;
    if (next.id === null) {
      halt();
      return;
    }
    begin(next.id);
  };

  const failed = (outcome) => {
    if (outcome.reason === "missing") {
      halt("playerMissing");
      return;
    }
    failures += 1;
    if (failures >= MAX_FAILURES) {
      halt("failures");
      return;
    }
    advance();
  };

  function settled(mine, outcome) {
    if (mine !== token) return;
    if (outcome.end === "ended") {
      failures = 0;
      staleRestarts = 0;
      advance();
      return;
    }
    if (outcome.end === "stale" && staleRestarts < MAX_STALE_RESTARTS) {
      staleRestarts += 1;
      begin(current, outcome.position, outcome.paused);
      return;
    }
    if (outcome.end === "failed") {
      failed(outcome);
      return;
    }
    position = outcome.position;
    halt();
  }

  const userStart = () => {
    failures = 0;
    staleRestarts = 0;
    message = null;
    notice = null;
  };

  const startWhenReady = (task) => {
    ensureLibrary();
    if (snap.songs.length > 0) {
      task();
      return;
    }
    whenReady = task;
  };

  const keepCurrent = () => {
    const ids = poolIds();
    if (ids.length === 0 || current === null) return;
    queue = rebuildQueue(queue, { ids, shuffle, random });
  };

  const changeFilter = (next) => {
    filter = next;
    keepCurrent();
    persist();
    emit();
  };

  const applySaved = (saved) => {
    mode = saved.mode;
    filter = saved.filter;
    volume = saved.volume;
    shuffle = saved.shuffle;
  };

  const resume = (saved) => {
    filter = normalizeFilter(filter, snap, map);
    if (countMatches(snap, filter) === 0) {
      filter = emptyFilter();
      notice = "filterReset";
    }
    if (songOf(saved.song) === null) {
      emit();
      return;
    }
    queue = startQueue({ ids: poolIds(), current: saved.song, shuffle, random });
    begin(saved.song, saved.position);
  };

  const onLibrary = (next) => {
    snap = next;
    reindex();
    if (snap.songs.length === 0) {
      emit();
      return;
    }
    const task = whenReady;
    whenReady = null;
    if (task !== null) task();
    emit();
  };
  library.on(onLibrary);

  const scheduleRelease = () => {
    if (cancelDuck !== null) cancelDuck();
    cancelDuck = after(Math.max(0, duck.until - now()), release);
  };

  function release() {
    cancelDuck = null;
    if (duck !== null && duck.until > now()) {
      scheduleRelease();
      return;
    }
    duck = null;
    player.setVolume(levelNow(), DUCK_UP_MS);
  }

  const onSound = ({ event, file, ms }) => {
    const next = duckFor(event, file, ms);
    if (next === null) return;
    duck = mergeDuck(duck, next, now());
    player.setVolume(levelNow(), DUCK_DOWN_MS);
    scheduleRelease();
  };
  if (sounds !== undefined) sounds.onPlay(onSound);

  const pause = () => {
    state = "paused";
    resumeOnUnmute = false;
    player.setPaused(true);
    persist();
    emit();
  };

  const resumePlay = () => {
    if (muted) return;
    state = "playing";
    player.setPaused(false);
    persist();
    emit();
  };

  const playFromFilter = () => {
    userStart();
    startWhenReady(startFresh);
  };

  const cutIn = () => {
    const ids = poolIds();
    if (ids.length === 0) {
      if (follow.phase === "victory") follow = followSongEnded(follow, now()).follow;
      emit();
      return;
    }
    queue = startQueue({ ids, current: null, shuffle, random, history: queue.history });
    if (state === "playing") begin(currentOf(queue));
    emit();
  };

  function setVolume(next) {
    volume = clampVolume(next);
    player.setVolume(levelNow(), VOLUME_FADE_MS);
    persist();
    emit();
  }

  return {
    view,
    on(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    status: () => player.status(),

    async init() {
      const saved = parseState(await textFile.read());
      if (saved === null) return;
      applySaved(saved);
      ensureLibrary();
      const last = await player.reported();
      if (last !== null) saved.position = reportedPosition(saved, last);
      const recent =
        saved.playing && saved.song !== null && now() - saved.savedAt < RESUME_WINDOW_MS;
      const sameLaunch = launch === null || saved.launch === null || saved.launch === launch;
      if (recent && sameLaunch) startWhenReady(() => resume(saved));
      emit();
    },

    playAll() {
      filter = emptyFilter();
      mode = "filter";
      follow = initialFollow();
      playFromFilter();
    },

    playPause() {
      if (state === "playing") {
        pause();
        return;
      }
      if (state === "paused") {
        resumePlay();
        return;
      }
      userStart();
      if (current !== null && begin(current, position)) return;
      startWhenReady(startFresh);
    },

    next() {
      userStart();
      if (current === null) {
        playFromFilter();
        return;
      }
      advance();
    },

    async prev() {
      userStart();
      const live = await player.status();
      const back = retreatQueue(queue, live?.position ?? 0);
      if (back.id === null) return;
      queue = back.queue;
      begin(back.id);
    },

    playSong(id) {
      if (songOf(id) === null) return;
      userStart();
      queue = startQueue({ ids: poolIds(), current: id, shuffle, random, history: queue.history });
      begin(id);
    },

    toggle(kind, key) {
      changeFilter(TOGGLES[kind](filter, key, snap, map));
    },

    clear(kind) {
      if (kind === "generation") changeFilter({ ...filter, generations: [], albums: [] });
      if (kind === "category") changeFilter({ ...filter, categories: [] });
    },

    setMode(next) {
      if (MODES[next] === undefined || next === mode) return;
      mode = next;
      follow = initialFollow();
      if (mode === "follow" && state === "playing") {
        startFresh();
      } else {
        keepCurrent();
      }
      persist();
      emit();
    },

    setShuffle(on) {
      shuffle = on === true;
      keepCurrent();
      persist();
      emit();
    },

    setVolume,

    stepVolume: (direction) => setVolume(volume + direction * VOLUME_STEP),

    setMuted(on) {
      if (on === muted) return;
      muted = on;
      if (on && state === "playing") {
        resumeOnUnmute = true;
        state = "paused";
        player.setPaused(true);
        persist();
      } else if (!on && resumeOnUnmute) {
        resumeOnUnmute = false;
        state = "playing";
        player.setPaused(false);
        persist();
      }
      emit();
    },

    setWorking(count) {
      if (mode !== "follow") return;
      const result = followTick(follow, { working: count, now: now() });
      follow = result.follow;
      if (result.change === null) return;
      cutIn();
    },

    async close() {
      stopPulse();
      if (cancelDuck !== null) cancelDuck();
      cancelDuck = null;
      whenReady = null;
      await persist();
      token += 1;
      state = "stopped";
      await player.close();
    },
  };
}
