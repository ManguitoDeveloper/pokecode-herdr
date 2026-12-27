/** @import PokeCodeView from "../view.js" */
import * as fs from "fs/promises";
import { appHome, fonts, readTextFile } from "herdr";
import { exec, watchFolder } from "../../../shared/lib/io/commands.js";
import { helperLine } from "../../../features/field/utils/callout.js";
import { collectSays } from "../../../features/field/utils/talk.js";
import { emptyChoices, readChoices } from "../../../features/field/utils/map-choice.js";
import {
  campRows,
  readKits,
  readPlacements,
  withGrounds,
} from "../../../features/field/utils/camps.js";
import { mapRows } from "../../../features/field/utils/map-menu.js";
import {
  createLevels,
  levelOptions,
  statWith,
} from "../../../features/field/controllers/levels.js";
import { MOD_DIR, fieldIn, spriteIn } from "../../../shared/assets/assets.js";
import { setStats } from "../../../shared/lib/io/stats.js";
import { noop } from "../../pokecode/utils/noop.js";
import { readTeams } from "../../../shared/lib/roster/teams.js";
import { leadFiles } from "../../pokecode/pokecode.model.js";
import { mergeLeads } from "../utils/harness-sessions.js";
import { needsStat, parseMtimes, statBatch } from "../utils/expiry.js";
import { readParts, runDone } from "../utils/state.js";
import { startRun, superseded } from "../utils/sync.js";
import {
  COALESCE_MS,
  GROUNDS_FILE,
  KITS_FILE,
  PLACEMENTS_FILE,
  RESUME_GAP_MS,
  STORE_FILES,
} from "../view.constants.js";
import { applyKinds, saveDrawn } from "./creatures.js";
import { readHarnesses } from "./harness-scan.js";
import { setMotionDebug } from "./motion-debug.js";

export function emptyStore() {
  return { path: null, text: null, choices: emptyChoices() };
}

async function readJson(path) {
  const text = await readTextFile(path);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function transcriptTimes(paths) {
  const stat = statBatch(paths);
  if (stat === null) return new Map();
  try {
    return parseMtimes(await exec("/usr/bin/stat", stat.args, { timeout: stat.timeout }));
  } catch {
    return new Map();
  }
}

async function readState(path) {
  try {
    return JSON.parse(await fs.readFile(path, "utf8"));
  } catch {
    return null;
  }
}

function doneField(finished, done, key) {
  return finished && done[key];
}

function textOf(finished, { start, done, desc }) {
  return {
    description:
      doneField(finished, done, "description") || desc?.description || start?.description || "",
    model: doneField(finished, done, "model") || start?.model || "",
    effort: doneField(finished, done, "effort") || start?.effort || "",
    output: doneField(finished, done, "output") || "",
  };
}

function entryOf({ start, done, desc, say }) {
  const base = start ?? done;
  if (!base) return null;
  const started = start?.started ?? done.ended;
  const finished = Boolean(done) && runDone(start, done, RESUME_GAP_MS);
  const text = textOf(finished, { start, done, desc });
  return {
    ...base,
    ...text,
    status: finished ? "done" : "working",
    started,
    ended: finished ? done.ended : null,
    stopped: finished && done.stopped === true,
    said: say?.at ?? 0,
    touched: null,
    line: helperLine({ finished, output: text.output, ended: done?.ended, say }),
  };
}

/** @param {PokeCodeView} view */
function noteChanged(view) {
  const seen = JSON.stringify([
    view.entries,
    [...view.says],
    [...view.leadFiles],
    [...(view.harnessFiles ?? [])],
  ]);
  if (seen === view.runs.seen) return false;
  view.runs.seen = seen;
  return true;
}

/** @param {PokeCodeView} view */
function publish(view, cx) {
  cx.notify();
  view.pc?.syncChildren();
}

/** @param {PokeCodeView} view */
export async function load(view) {
  const run = startRun(view.runs);
  let names = [];
  try {
    names = await fs.readdir(view.dir);
  } catch {
    names = [];
  }
  const parts = await readParts(
    names,
    (name) => readState(`${view.dir}/${name}`),
    view.stateCache,
    RESUME_GAP_MS
  );
  if (superseded(view.runs, run)) return false;
  await readHarnesses(view);
  if (superseded(view.runs, run)) return false;
  view.sayRecords = [...parts.values()].map((part) => part.say);
  view.says = collectSays(view.sayRecords);
  view.hookFiles = leadFiles(view.sayRecords);
  view.leadFiles = mergeLeads(view);
  const entries = [];
  for (const part of parts.values()) {
    const entry = entryOf(part);
    if (entry) entries.push(entry);
  }
  const asked = entries.filter((entry) => needsStat(view.clock.now(), entry, entries));
  const times = await transcriptTimes(asked.map((entry) => entry.transcript));
  for (const entry of asked) entry.touched = times.get(entry.transcript) ?? null;
  if (superseded(view.runs, run)) return false;
  view.entries = entries;
  return noteChanged(view);
}

/** @param {PokeCodeView} view */
export function watch(view, cx) {
  if (view.watching) return;
  view.watching = true;
  cx.spawn(async (cx) => {
    try {
      await exec("mkdir", ["-m", "700", "-p", view.dir]);
      let next = watchFolder(view.dir);
      for (;;) {
        await next;
        await cx.sleep(COALESCE_MS);
        next = watchFolder(view.dir);
        next.catch(noop);
        if (await load(view)) publish(view, cx);
      }
    } catch {
      view.watching = false;
    }
  });
}

/** @param {PokeCodeView} view */
export function reload(view, cx) {
  cx.spawn(async (cx) => {
    if (await load(view)) publish(view, cx);
  });
}

/** @param {PokeCodeView} view */
async function loadStores(view, base) {
  view.teamPath = `${base}/.team.json`;
  view.teamText = await readTextFile(view.teamPath);
  for (const [name, file] of Object.entries(STORE_FILES)) {
    const store = view.stores[name];
    store.path = `${base}/${file}`;
    store.text = await readTextFile(store.path);
    store.choices = readChoices(store.text);
  }
}

async function readIcons(base) {
  try {
    return await fs.readdir(spriteIn(base, "icons"));
  } catch {
    return [];
  }
}

/** @param {PokeCodeView} view */
function placeMaps(view, config, maps, built) {
  view.pinned = Number.isInteger(config.field.map)
    ? Math.min(Math.max(config.field.map - 1, 0), maps.maps.length - 1)
    : null;
  view.files = built ? built.maps.map((entry) => entry.file) : [];
  view.overs = built ? built.maps.map((entry) => entry.over ?? null) : [];
  view.waters = built ? built.maps.map((entry) => entry.water ?? []) : [];
  view.rows = mapRows(maps);
}

/** @param {PokeCodeView} view */
function applySettings(view, base, settings) {
  setStats(settings?.pokecode?.debug?.stats, view.clock);
  setMotionDebug(view, settings?.pokecode?.debug?.motion);
  view.motion.setFlag(settings?.look?.chrome?.reduceMotion);
  view.motion.read();
  view.levels = createLevels({
    ...levelOptions(settings?.pokecode?.zoom),
    base,
    exec,
    stat: statWith(exec),
    exists: (path) => fs.exists(path),
    readText: (path) => readTextFile(path),
    onReady: () => view.host.notify(),
  });
  view.levels.prune();
}

/** @param {PokeCodeView} view */
async function loadCamps(view, base, maps) {
  view.kits = withGrounds(
    readKits((await readTextFile(`${base}/${KITS_FILE}`)) ?? ""),
    (await readTextFile(`${base}/${GROUNDS_FILE}`)) ?? ""
  );
  view.campRows = campRows(view.kits);
  const placements =
    readPlacements((await readTextFile(`${base}/${PLACEMENTS_FILE}`)) ?? "") ?? undefined;
  view.maps = { ...maps, grounds: view.kits.grounds, placements };
}

/** @param {PokeCodeView} view */
export async function loadAssets(view) {
  const base = `${appHome()}/${MOD_DIR}`;
  const config = await readJson(`${base}/config.json`);
  const built = await readJson(fieldIn(base, "maps.json"));
  const maps = built ?? (await readJson(`${base}/tools/fixtures/maps.sample.json`));
  if (!config || !maps) return;
  const manifest = await readJson(spriteIn(base, "manifest.json"));
  await loadStores(view, base);
  const icons = await readIcons(base);
  placeMaps(view, config, maps, built);
  const saved = readTeams(view.teamText);
  for (const [id, team] of Object.entries(view.teams)) Object.assign(team, saved[id]);
  view.config = config;
  view.manifest = manifest;
  view.picker.manifest = manifest;
  view.icons = new Set(icons);
  view.iconSizes = (await readJson(spriteIn(base, "icons/sizes.json"))) ?? {};
  view.font = fonts().includes(config.look.font) ? config.look.font : null;
  applySettings(view, base, await readJson(`${base}/pokecode.json`));
  await loadCamps(view, base, maps);
  if (applyKinds(view)) await saveDrawn(view);
}
