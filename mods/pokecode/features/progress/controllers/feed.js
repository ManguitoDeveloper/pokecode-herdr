import { buildProgressModel } from "../progress.model.js";
import { parseRecord } from "../utils/record.js";
import { isSilent, stateOf } from "../utils/state.js";
import { UNASKED, createAsked, sameAsked } from "./asked.js";
import { createPicks } from "./picks.js";
import { createRecent } from "./recent.js";
import { createWorkReader } from "./work.js";

export const RETRY_MS = 5000;

const KIT_FILE = "kit.json";
/** @type {(...args: any[]) => any} */
const NEVER = () => new Promise(() => {});
const runNow = (task) => task();
const approvedByPlanMode = (approved, planPath) =>
  approved?.via === "plan-mode" && approved.plan === planPath;

export function createProgressFeed({
  watchFolder,
  readTextFile,
  writeTextFile,
  readdir,
  dir,
  picksPath,
  sleep = NEVER,
  spawn = runNow,
  now = Date.now,
  onChange,
}) {
  const loops = new Map();
  const asking = createAsked();
  let wanted = UNASKED;
  let chosen = null;
  let unsaved = false;
  let kit = null;
  let running = false;
  let busy = false;
  let again = false;
  let signature = "";
  let current = null;

  async function readText(path) {
    try {
      return await readTextFile(path);
    } catch {
      return null;
    }
  }

  const reader = createWorkReader({ readText, readdir });
  const picks = createPicks({ path: picksPath, readTextFile, writeTextFile });
  const recentTopics = createRecent({ dir, readdir, readText });

  async function recordOf(session) {
    if (session === null) return null;
    const text = await readText(`${dir}/${session}.json`);
    return text === null ? null : parseRecord(text);
  }

  async function pickFor(session, record) {
    if (session === null) return null;
    if (record?.topics.some((entry) => entry.by !== "read")) {
      await picks.drop(session);
      return null;
    }
    const pick = await picks.get(session);
    return pick !== null && (await reader.readable(pick)) ? pick : null;
  }

  async function inKit(cwd) {
    for (let folder = cwd ?? ""; folder !== ""; folder = folder.slice(0, folder.lastIndexOf("/"))) {
      try {
        if ((await readdir(`${folder}/.agents`)).includes(KIT_FILE)) return true;
      } catch {
        continue;
      }
    }
    return false;
  }

  async function silentReason(asked, record) {
    if (!isSilent({ ...asked, record, now: now() })) return null;
    const cwd = record?.cwd ?? asked.cwd;
    if (kit?.cwd !== cwd) kit = { cwd, reason: (await inKit(cwd)) ? "kit" : "setup" };
    return kit.reason === "setup" && asked.harness === "antigravity" ? asked.harness : kit.reason;
  }

  function stopLoop(folder) {
    const loop = loops.get(folder);
    loops.delete(folder);
    if (!loop) return;
    loop.active = false;
    loop.watch?.cancel?.();
  }

  async function changed(folder, paths, loop) {
    if (!loop.active) return;
    if (folder === dir) recentTopics.changed(paths);
    await refresh();
  }

  function startLoop(folder) {
    const loop = { active: true, watch: null };
    loops.set(folder, loop);
    spawn(async () => {
      while (loop.active && running) {
        try {
          loop.watch = watchFolder(folder);
          await changed(folder, await loop.watch, loop);
        } catch {
          if (!loop.active) return;
          await sleep(RETRY_MS);
          await changed(folder, [folder], loop).catch(() => {});
        }
      }
    });
  }

  function syncLoops(folders) {
    const wantedFolders = new Set([dir, ...folders]);
    for (const folder of [...loops.keys()]) if (!wantedFolders.has(folder)) stopLoop(folder);
    for (const folder of wantedFolders) if (!loops.has(folder)) startLoop(folder);
  }

  async function load() {
    const asked = wanted;
    if (asked.unknown) return;
    const record = await recordOf(asked.session);
    const pick = await pickFor(asked.session, record);
    const { state, topics } = stateOf({ ...asked, record, pick });
    const offered =
      state === "empty" && asked.session !== null
        ? await recentTopics.offered({ session: asked.session, cwd: record?.cwd ?? asked.cwd })
        : [];
    const { entry, labels, work } = await reader.show(topics, chosen);
    const silent = await silentReason(asked, record);
    if (!running || asked !== wanted) return;
    syncLoops(work.folders);
    const model = {
      ...buildProgressModel({
        pointer: record === null && topics.length === 0 ? null : { ...record, topics },
        topic: entry?.topic ?? null,
        checklist: work.checklist.text,
        plan: work.plan.text,
        planMode: approvedByPlanMode(record?.approved, work.planPath),
        labels,
        words: work.words,
      }),
      missing: work.missing,
      state,
      picked: state === "picked" && entry === pick,
      recent: offered.map((item) => item.topic),
      silent,
      unsaved,
    };
    const next = JSON.stringify(model);
    if (next === signature) return;
    signature = next;
    current = model;
    onChange(model);
  }

  async function refresh() {
    if (!running) return;
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    try {
      do {
        again = false;
        await load();
      } while (again && running);
    } finally {
      busy = false;
    }
  }

  function clear() {
    unsaved = false;
    signature = "";
    current = null;
  }

  async function saved(write) {
    const { session } = wanted;
    const done = await write;
    if (session === wanted.session) unsaved = !done;
  }

  async function unpick() {
    if (current?.picked !== true) return;
    await saved(picks.drop(wanted.session));
    chosen = null;
    await refresh();
  }

  return {
    start() {
      if (running) return Promise.resolve();
      running = true;
      return refresh();
    },
    stop() {
      running = false;
      for (const folder of [...loops.keys()]) stopLoop(folder);
      reader.forget();
      recentTopics.forget();
      kit = null;
      clear();
    },
    /** @param {{ session?: unknown, terminal?: unknown, [key: string]: unknown }} [chat] */
    select(chat = {}) {
      const next = asking(chat);
      if (sameAsked(wanted, next)) return Promise.resolve();
      const switched = wanted.session !== next.session || next.unknown;
      wanted = next;
      if (switched) {
        chosen = null;
        kit = null;
        recentTopics.reset();
        reader.forget();
        if (current !== null) {
          clear();
          onChange(null);
        }
      }
      return refresh();
    },
    async choose(topic) {
      if (topic === null) return unpick();
      const { session } = wanted;
      const offered = current?.state === "empty" ? recentTopics.find(topic) : null;
      if (!offered && chosen === topic) return;
      unsaved = false;
      if (offered) await saved(picks.set(session, offered));
      chosen = offered ? null : topic;
      await refresh();
    },
    refresh,
    model: () => current,
    active: () => running,
  };
}
