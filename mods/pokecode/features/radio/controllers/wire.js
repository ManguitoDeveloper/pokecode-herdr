import { MOD_DIR } from "../../../shared/assets/assets.js";
import { createRadio } from "../radio.js";
import { RADIO_CATALOG } from "../utils/catalog.js";
import { RADIO_OVERRIDES } from "../utils/overrides.data.js";
import { FIND, createRadioLibrary, radioPaths } from "./library.js";
import { PLAYER_SCRIPT, createRadioPlayer } from "./player.js";

const DENIED = /Operation not permitted/;
const POLL_GAP_MS = 1000;
const IDLE_RESULT = Object.freeze({ code: 1, stdout: "", stderr: "" });
const noExec = async () => IDLE_RESULT;
const noRead = async () => null;
const noWrite = async () => null;

export const radioMuted = (look, settings) =>
  look?.sound !== true || settings?.sounds?.enabled === false;

export const radioInert = ({ checking, readOnly, config }) =>
  checking === true || (readOnly === true && String(config?.stateDir ?? "").trim() === "");

export function modPath(file, base) {
  if (file === null || !file.startsWith(`${base}/`)) return file;
  return `${MOD_DIR}/${file.slice(base.length + 1)}`;
}

const shortPath = (path, home) => {
  if (path === home) return "~";
  if (path.startsWith(`${home}/`)) return `~${path.slice(home.length)}`;
  return path;
};

export function createRadioWire(deps) {
  const {
    now,
    spawn,
    timer,
    home,
    base,
    config,
    silent,
    sounds,
    random,
    launch,
    inert = false,
  } = deps;
  const exec = inert ? noExec : deps.exec;
  const readTextFile = inert ? noRead : deps.readTextFile;
  const writeTextFile = inert ? noWrite : deps.writeTextFile;
  const paths = radioPaths(config, home, base);
  let denied = false;
  let status = null;
  let polledAt = -Infinity;
  let ui = { cursor: null, open: {} };

  const probe = async (command, args, options) => {
    const result = await exec(command, args, options);
    if (command === FIND) denied = DENIED.test(result.stderr ?? "");
    return result;
  };

  const after = (ms, run) => {
    const task = timer(ms, run);
    return () => task.cancel();
  };

  const library = createRadioLibrary({
    exec: probe,
    readTextFile,
    writeTextFile,
    spawn,
    paths,
    base,
    map: RADIO_CATALOG,
    overrides: RADIO_OVERRIDES,
  });
  const thumbOf = (hash) => modPath(library.thumbPath(hash), base);
  const player = createRadioPlayer({
    exec,
    readTextFile,
    writeTextFile,
    now,
    after,
    dir: paths.stateDir,
    script: `${base}/${PLAYER_SCRIPT}`,
  });
  const radio = createRadio({
    library: { ...library, thumbPath: thumbOf },
    player,
    map: RADIO_CATALOG,
    readTextFile,
    writeTextFile,
    stateDir: paths.stateDir,
    now,
    after,
    random,
    sounds,
    launch,
    silent,
  });
  let view = radio.view();
  radio.on((next) => {
    if (next.song?.id !== view.song?.id) status = null;
    view = next;
  });

  return {
    radio,
    map: RADIO_CATALOG,
    folder: shortPath(paths.folder, home),
    view: () => view,
    status: () => status,
    denied: () => denied && view.library.state !== "ready",
    thumbOf,
    ui: () => ui,
    setPanel(id, on) {
      ui = { ...ui, open: { ...ui.open, [id]: on } };
    },
    setCursor(id) {
      ui = { ...ui, cursor: id };
    },
    open() {
      if (!inert) library.start();
    },
    async refresh() {
      if (!inert) await library.refresh();
    },
    async init() {
      if (!inert) await radio.init();
    },
    async close() {
      if (!inert) await radio.close();
    },
    async poll() {
      if (inert || now() - polledAt < POLL_GAP_MS) return false;
      polledAt = now();
      const next = await radio.status();
      const changed = JSON.stringify(next) !== JSON.stringify(status);
      status = next;
      return changed;
    },
    sync({ muted, working }) {
      if (inert) return;
      radio.setMuted(muted);
      radio.setWorking(working);
    },
  };
}
