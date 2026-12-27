import { HARNESS_BY_ID } from "./harness.registry.js";

/** @import { Harness, HarnessCapabilities } from "./harness.types.js" */

export const DEFAULT_ID = "claude";
export const DEFAULT_MASCOT = HARNESS_BY_ID[DEFAULT_ID].mascot.id;
const INHERIT = "inherit";
const MODEL_WORD = /[-_\s]/;

/** @type {Readonly<Harness>} */
export const FALLBACK = Object.freeze({
  id: "unknown",
  name: "",
  team: null,
  mascot: null,
  run: Object.freeze([]),
  programKeys: Object.freeze([]),
  herdrApps: Object.freeze([]),
  resume: null,
  askTools: Object.freeze([]),
  planTools: Object.freeze([]),
  modelPrefix: "",
  modelFamilies: Object.freeze([]),
  roleFolders: Object.freeze([]),
  builtinTypes: Object.freeze([]),
  capabilities: Object.freeze({
    engineChat: false,
    compose: false,
    stop: false,
    answer: false,
    modeSwitch: false,
    modelPicker: false,
    slashCommands: false,
    usageQuota: false,
    usageTokens: false,
    progressTasks: false,
    compactCue: false,
    sessionEnd: false,
    toolFailureCue: false,
  }),
});

/**
 * @param {string} id
 * @returns {Readonly<Harness>}
 */
export function harnessOf(id) {
  return Object.hasOwn(HARNESS_BY_ID, id) ? HARNESS_BY_ID[id] : FALLBACK;
}

/** @param {{ harness?: string } | null} [record] */
export function harnessOfRecord(record) {
  return harnessOf(record?.harness ?? DEFAULT_ID);
}

const harnessListing = (field, value) =>
  Object.values(HARNESS_BY_ID).find((harness) => harness[field].includes(value)) ?? null;

/** @param {{ program?: { key?: string } } | null} [pane] */
export function harnessOfPane(pane) {
  return harnessListing("programKeys", pane?.program?.key);
}

/**
 * @param {Record<string, string> | undefined} named
 * @param {{ address: string, program?: { key?: string } }} pane
 */
export function harnessAt(named, pane) {
  const id = named?.[pane.address];
  return id ? harnessOf(id) : harnessOfPane(pane);
}

/** @param {string} [app] */
export function harnessOfApp(app) {
  return harnessListing("herdrApps", app);
}

/** @param {string[]} [argv] */
export function harnessOfArgv(argv) {
  const program = String(argv?.[0] ?? "")
    .split("/")
    .pop();
  return harnessListing("run", program);
}

/** @param {Readonly<Harness>} harness */
export function mascotOf(harness) {
  return harness.mascot;
}

/** @param {Readonly<Harness> | null} [harness] */
export function mascotIdOf(harness) {
  return harness?.mascot?.id ?? DEFAULT_MASCOT;
}

/** @param {Readonly<Harness>} harness */
export function teamOf(harness) {
  return harness.team;
}

/**
 * @param {Readonly<Harness>} harness
 * @param {keyof HarnessCapabilities} key
 */
export function capable(harness, key) {
  return harness.capabilities[key] === true;
}

const capital = (word) => word.charAt(0).toUpperCase() + word.slice(1);

/**
 * @param {Readonly<Harness>} harness
 * @param {string | null} [model]
 */
export function modelLabel(harness, model) {
  const raw = String(model ?? "")
    .trim()
    .toLowerCase();
  if (raw === "") return "";
  if (raw === INHERIT) return capital(INHERIT);
  const family = harness.modelFamilies.find((name) => raw.includes(name));
  if (family) return capital(family);
  return capital(raw.replace(harness.modelPrefix, "").split(MODEL_WORD)[0]);
}
