import { ANTIGRAVITY_EFFORTS } from "../../../../../../../shared/lib/harness/antigravity-controls.constants.js";
import {
  ANTIGRAVITY_CANCEL,
  ANTIGRAVITY_HINT,
  ANTIGRAVITY_MODE_BY_LABEL,
  ANTIGRAVITY_QUEUED,
} from "../antigravity.constants.js";

const MAX_WIDTH = 1000;
const LEFTS = Object.freeze([ANTIGRAVITY_HINT, ANTIGRAVITY_CANCEL, ANTIGRAVITY_QUEUED]);
const GAP = "  ";
const PART_GAP = " · ";
const FLAG = "⚑";
const CUTS = Object.freeze(["...", "…"]);
const EFFORTS = new Set(ANTIGRAVITY_EFFORTS);
const MODEL = /^[A-Z][A-Za-z0-9 .()-]{0,60}$/;
const CAPITAL = /^[A-Z]/;
const PLANNING_MODEL = "Orchestrator";

function oneModel(parts) {
  const names = EFFORTS.has(parts.at(-1)) ? parts.slice(0, -1) : parts;
  const planned = names.length === 2 && names[0] === PLANNING_MODEL;
  return (names.length === 1 || planned) && CAPITAL.test(names[0]);
}

function modeOf(parts) {
  const [first] = parts;
  if (Object.hasOwn(ANTIGRAVITY_MODE_BY_LABEL, first)) return ANTIGRAVITY_MODE_BY_LABEL[first];
  return oneModel(parts) ? "default" : null;
}

const modelOf = (part = "") =>
  MODEL.test(part) && !CUTS.some((cut) => part.endsWith(cut)) ? part : null;

function labelOf(label) {
  const all = label.split(PART_GAP);
  const flag = all.findIndex((part) => part.startsWith(FLAG));
  const parts = flag === -1 ? all : all.slice(0, flag);
  const named = Object.hasOwn(ANTIGRAVITY_MODE_BY_LABEL, parts[0]) ? parts.slice(1) : parts;
  const effort = EFFORTS.has(named.at(-1)) ? named.at(-1) : null;
  const models = effort === null ? named : named.slice(0, -1);
  const mode = modeOf(parts);
  const unnamed = mode === null && models.length > 1;
  return { mode, modelName: unnamed ? null : modelOf(models[0]), effort };
}

export function footerOf(row, width) {
  if (row === undefined || width > MAX_WIDTH || row.length !== width) return null;
  const left = LEFTS.find((words) => row.startsWith(words)) ?? "";
  const rest = row.slice(left.length);
  if (!rest.startsWith(GAP)) return null;
  const label = rest.trim();
  if (label === "" || label.includes(GAP)) return null;
  return { left, ...labelOf(label) };
}
