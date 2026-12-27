import {
  POINTER_VERSION,
  buildProgressModel,
  checklistInFolder,
  checklistSection,
  humanPlanFolder,
  isAllowedPath,
  pairedChecklistPath,
  pairedPlanPath,
  usesStatusWords,
} from "../progress.model.js";

export const RETRY_MS = 5000;

const POINTER_EXTENSION = ".json";
/** @type {(...args: any[]) => any} */
const NEVER = () => new Promise(() => {});
const runNow = (task) => task();
const safe = (value) => String(value ?? "").replace(/[^a-zA-Z0-9_-]/g, "");
const allowed = (path) => (isAllowedPath(path) ? path : null);
const folderOf = (path) => path.slice(0, path.lastIndexOf("/"));
const NO_TEXT = Object.freeze({ text: null, missing: false });

function parsePointer(text) {
  try {
    const pointer = JSON.parse(text);
    if (pointer?.v !== POINTER_VERSION) return null;
    return {
      ...pointer,
      topics: Array.isArray(pointer.topics) ? pointer.topics : [],
      tasks: Array.isArray(pointer.tasks) ? pointer.tasks : [],
    };
  } catch {
    return null;
  }
}

function cleanPointer(pointer) {
  if (pointer === null) return null;
  const topics = pointer.topics
    .filter((entry) => entry && typeof entry.topic === "string")
    .map((entry) => ({ ...entry, checklist: allowed(entry.checklist), plan: allowed(entry.plan) }))
    .filter((entry) => entry.checklist !== null || entry.plan !== null);
  return { ...pointer, topics };
}

export function createProgressFeed({
  watchFolder,
  readTextFile,
  readdir,
  dir,
  sleep = NEVER,
  spawn = runNow,
  onChange,
}) {
  const loops = new Map();
  const texts = new Map();
  let wanted = { session: null, terminal: null };
  let chosen = null;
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

  async function readKept(path) {
    const text = await readText(path);
    if (text !== null) {
      texts.set(path, text);
      return { text, missing: false };
    }
    if (texts.has(path)) return { text: texts.get(path), missing: true };
    return { text: null, missing: false };
  }

  async function pointerBySession(session) {
    const text = await readText(`${dir}/${safe(session)}${POINTER_EXTENSION}`);
    return text === null ? null : parsePointer(text);
  }

  async function pointerByTerminal(terminal) {
    let names = [];
    try {
      names = await readdir(dir);
    } catch {
      return null;
    }
    const found = [];
    for (const name of names.filter((item) => item.endsWith(POINTER_EXTENSION))) {
      const text = await readText(`${dir}/${name}`);
      const pointer = text === null ? null : parsePointer(text);
      if (pointer?.terminal === terminal) found.push(pointer);
    }
    return found.sort((left, right) => (right.updated ?? 0) - (left.updated ?? 0))[0] ?? null;
  }

  async function findPointer() {
    if (wanted.session) return pointerBySession(wanted.session);
    if (wanted.terminal) return pointerByTerminal(wanted.terminal);
    return null;
  }

  async function candidateChecklists(entry, pointer, sameName) {
    const bound = pointer.topics.map((item) => item.checklist).filter((path) => path !== null);
    const folder = humanPlanFolder(entry.plan);
    let names = [];
    try {
      names = folder === null ? [] : await readdir(folder);
    } catch {
      names = [];
    }
    const beside = names
      .map((name) => checklistInFolder(folder, name))
      .filter((path) => path !== null);
    return [...new Set([...bound, ...beside])].filter((path) => path !== sameName);
  }

  async function locateSection(entry, pointer) {
    if (entry.checklist !== null || entry.plan === null) return null;
    const sameName = allowed(pairedChecklistPath(entry.plan));
    if (sameName !== null && (await readText(sameName)) !== null) return null;
    for (const path of await candidateChecklists(entry, pointer, sameName)) {
      const text = await readText(path);
      const section = text === null ? null : checklistSection(path, text, entry.plan);
      if (section !== null) return { path, section };
    }
    return null;
  }

  async function readWork(entry, located) {
    let checklistPath = entry?.checklist ?? null;
    let planPath = entry?.plan ?? null;
    if (checklistPath === null && planPath !== null)
      checklistPath = located?.path ?? allowed(pairedChecklistPath(planPath));
    const checklist = checklistPath === null ? NO_TEXT : await readKept(checklistPath);
    if (checklist.text === null) checklistPath = null;
    if (planPath === null && checklist.text !== null)
      planPath = pairedPlanPath(checklistPath, checklist.text);
    const plan = checklist.text === null && planPath !== null ? await readKept(planPath) : NO_TEXT;
    const folders = [checklistPath, plan.text === null ? null : planPath]
      .filter((path) => path !== null)
      .map(folderOf);
    const slice =
      located && checklist.text !== null
        ? checklistSection(checklistPath, checklist.text, planPath)
        : null;
    const shown = located ? { text: slice?.text ?? null, missing: checklist.missing } : checklist;
    return {
      checklist: shown,
      words: usesStatusWords(checklistPath),
      plan,
      planPath,
      folders,
      missing: checklist.missing || plan.missing,
    };
  }

  function stopLoop(folder) {
    const loop = loops.get(folder);
    loops.delete(folder);
    if (!loop) return;
    loop.active = false;
    loop.watch?.cancel?.();
  }

  function startLoop(folder) {
    const loop = { active: true, watch: null };
    loops.set(folder, loop);
    spawn(async () => {
      while (loop.active && running) {
        try {
          loop.watch = watchFolder(folder);
          await loop.watch;
          if (loop.active) await refresh();
        } catch {
          if (!loop.active) return;
          await sleep(RETRY_MS);
          if (loop.active) await refresh();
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
    const pointer = cleanPointer(await findPointer());
    const entry =
      pointer?.topics.find((item) => item.topic === chosen) ?? pointer?.topics[0] ?? null;
    const located = new Map();
    for (const item of pointer?.topics ?? [])
      located.set(item.topic, await locateSection(item, pointer));
    const labels = Object.fromEntries(
      [...located]
        .filter(([, found]) => found !== null)
        .map(([name, found]) => [name, found.section.title])
    );
    const work = await readWork(entry, located.get(entry?.topic) ?? null);
    syncLoops(work.folders);
    const planMode =
      pointer?.approved?.via === "plan-mode" && pointer.approved.plan === work.planPath;
    const model = {
      ...buildProgressModel({
        pointer,
        topic: entry?.topic ?? null,
        checklist: work.checklist.text,
        plan: work.plan.text,
        planMode,
        labels,
        words: work.words,
      }),
      missing: work.missing,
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

  return {
    start() {
      if (running) return Promise.resolve();
      running = true;
      return refresh();
    },
    stop() {
      running = false;
      for (const folder of [...loops.keys()]) stopLoop(folder);
      texts.clear();
      signature = "";
      current = null;
    },
    select({ session = null, terminal = null } = {}) {
      if (wanted.session === session && wanted.terminal === terminal) return Promise.resolve();
      wanted = { session, terminal };
      chosen = null;
      texts.clear();
      return refresh();
    },
    choose(topic) {
      if (chosen === topic) return Promise.resolve();
      chosen = topic;
      return refresh();
    },
    refresh,
    model: () => current,
    active: () => running,
  };
}
