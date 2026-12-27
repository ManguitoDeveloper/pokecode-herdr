import { SOUND_MANIFEST } from "../../../shared/assets/assets.js";
import { CUE_FRESH_MS } from "../sounds.model.js";
import { createSoundBus } from "./bus.js";

const WATCH_RETRY_MS = 5000;

const isCueName = (name) => name.endsWith(".json");

export function parseCue(text) {
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed?.event !== "string" || !Number.isFinite(parsed.at)) return null;
    return { event: parsed.event, at: parsed.at };
  } catch {
    return null;
  }
}

export function createSoundWire({
  base,
  dir,
  readOnly,
  settings,
  look,
  readTextFile,
  readdir,
  exec,
  watchFolder,
  playSound,
  now,
  timer,
  sleep,
  spawn,
}) {
  let sounds = null;
  let manifest = null;
  const seen = new Set();

  const readText = async (path) => {
    try {
      return await readTextFile(path);
    } catch {
      return null;
    }
  };

  const refresh = async () => {
    sounds = await readText(`${base}/.sounds.json`);
    if (manifest !== null) return;
    const text = await readText(`${base}/${SOUND_MANIFEST}`);
    if (text === null) return;
    try {
      manifest = JSON.parse(text);
    } catch {
      manifest = null;
    }
  };

  const bus = createSoundBus({
    play: (file) => {
      if (!readOnly) playSound(`${base}/${file}`);
    },
    now,
    timer,
    gates: {
      herdr: () => settings()?.sounds?.enabled !== false,
      pokecode: () => look()?.sound === true,
    },
    read: () => ({ sounds, manifest }),
  });

  const cue = (event) => {
    refresh();
    bus.cue(event);
  };

  const names = async () => {
    try {
      return (await readdir(dir)).filter(isCueName).sort();
    } catch {
      return null;
    }
  };

  const scan = async () => {
    const present = await names();
    if (present === null) return;
    for (const name of seen) {
      if (!present.includes(name)) seen.delete(name);
    }
    for (const name of present.filter((each) => !seen.has(each))) {
      seen.add(name);
      const text = await readText(`${dir}/${name}`);
      const found = text === null ? null : parseCue(text);
      if (found !== null && now() - found.at <= CUE_FRESH_MS) cue(found.event);
    }
  };

  const loop = async () => {
    for (;;) {
      try {
        await Promise.all([watchFolder(dir), scan()]);
      } catch {
        await sleep(WATCH_RETRY_MS);
      }
    }
  };

  const start = () => {
    if (readOnly) return;
    spawn(async () => {
      refresh();
      await exec("mkdir", ["-m", "700", "-p", dir]).catch(() => null);
      for (const name of (await names()) ?? []) seen.add(name);
      await loop();
    });
  };

  return { cue, start, onPlay: (listener) => bus.onPlay(listener) };
}
