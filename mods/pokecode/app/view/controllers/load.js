/** @import PokeCodeView from "../view.js" */
import * as fs from "fs/promises";
import { appHome, fonts } from "herdr";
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
import { MOD_DIR } from "../../../shared/assets/assets.js";
import { setStats } from "../../../shared/lib/io/stats.js";
import { findCreatures } from "../../../shared/lib/sprites/sprites.js";
import { noop } from "../../pokecode/utils/noop.js";
import { readTeams } from "../../../shared/lib/roster/teams.js";
import { leadFiles } from "../../pokecode/pokecode.model.js";
import { mergeLeads } from "../utils/harness-sessions.js";
import { needsStat, parseMtimes, statBatch } from "../utils/expiry.js";
import { readParts, runDone } from "../utils/state.js";
import { startRun, superseded } from "../utils/sync.js";
import { COALESCE_MS, RESUME_GAP_MS } from "../view.constants.js";
import { applyKinds, saveDrawn } from "./creatures.js";
import { readHarnesses } from "./harness-scan.js";
import { setMotionDebug } from "./motion-debug.js";
import { readAssets } from "./asset-read.js";
import { openLevels } from "./levels-setup.js";

export function emptyStore() {
  return { path: null, text: null, choices: emptyChoices() };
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

/**
 * @param {PokeCodeView} view
 * @param {Awaited<ReturnType<typeof readAssets>>} read
 */
function takeStores(view, read) {
  view.teamPath = read.teamPath;
  view.teamText = read.teamText;
  for (const { name, path, text } of read.stores)
    Object.assign(view.stores[name], { path, text, choices: readChoices(text) });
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
  openLevels(view, base, settings?.pokecode?.zoom);
}

/** @param {PokeCodeView} view */
function placeCamps(view, { kits, grounds, placed }, maps) {
  view.kits = withGrounds(readKits(kits ?? ""), grounds ?? "");
  view.campRows = campRows(view.kits);
  const placements = readPlacements(placed ?? "") ?? undefined;
  view.maps = { ...maps, grounds: view.kits.grounds, placements };
}

/**
 * @param {PokeCodeView} view
 * @param {{ settled?: boolean, current?: () => boolean }} [options]
 */
export async function loadAssets(view, { settled = false, current = () => true } = {}) {
  const base = `${appHome()}/${MOD_DIR}`;
  const creatures = await findCreatures(base, exec, current);
  const read = await readAssets(base, settled);
  if (read === null || !current()) return false;
  const { config, maps, built, manifest, icons } = read;
  view.creatures = creatures;
  takeStores(view, read);
  placeMaps(view, config, maps, built);
  const saved = readTeams(view.teamText);
  for (const [id, team] of Object.entries(view.teams)) Object.assign(team, saved[id]);
  view.config = config;
  view.manifest = manifest;
  view.picker.manifest = manifest;
  view.icons = new Set(icons);
  view.iconSizes = read.iconSizes ?? {};
  view.font = fonts().includes(config.look.font) ? config.look.font : null;
  applySettings(view, base, read.settings);
  placeCamps(view, read.camps, maps);
  if (applyKinds(view)) await saveDrawn(view);
  return true;
}
