import { clampChatWidth } from "../../../shared/ui/glass.js";
import { SIZES } from "../../../shared/theme/tokens.js";

export const DOCK_ID = "termcol";
export const HOLD_MS = 400;
export const MODE = Object.freeze({ manual: "manual", auto: "auto" });

export const ABSENT_DOCK = Object.freeze({ present: false, shown: false, px: 0 });

function find(node, id) {
  if (node === null || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = find(child, id);
    if (found !== null) return found;
  }
  return null;
}

export function dockOf(tree) {
  const node = find(tree, DOCK_ID);
  if (node === null) return ABSENT_DOCK;
  return { present: true, shown: node.hidden !== true, px: node.size?.px ?? 0 };
}

export function dockPx(width, windowWidth) {
  return clampChatWidth(width, { width: windowWidth }) + 2 * SIZES.margin;
}

export function wantsTerminal({ view, modes, open, page }) {
  if (!open || page !== "chat" || view.tab === null) return false;
  if (view.kind === "shell") return true;
  if (view.kind !== "claude") return false;
  return modes[view.tab] !== undefined;
}

export function freshGate() {
  return { scope: null, terminal: false, candidate: false, since: 0 };
}

export function settleLayout(gate, { scope, wanted, now, holdMs = HOLD_MS }) {
  if (gate.scope !== scope) return { scope, terminal: wanted, candidate: wanted, since: now };
  if (wanted === gate.terminal) return { ...gate, candidate: wanted, since: now };
  if (wanted !== gate.candidate) return { ...gate, candidate: wanted, since: now };
  if (now - gate.since < holdMs) return gate;
  return { ...gate, terminal: wanted };
}

export function withMode(modes, tab, mode) {
  if (!tab) return modes;
  return { ...modes, [tab]: mode };
}

export function withoutMode(modes, tab) {
  if (modes[tab] === undefined) return modes;
  return Object.fromEntries(Object.entries(modes).filter(([key]) => key !== tab));
}

export function pruneModes(modes, tabs) {
  const live = new Set(tabs);
  const kept = Object.entries(modes).filter(([tab]) => live.has(tab));
  if (kept.length === Object.keys(modes).length) return modes;
  return Object.fromEntries(kept);
}

export function parseModes(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  const valid = new Set(Object.values(MODE));
  return Object.fromEntries(Object.entries(value).filter(([, mode]) => valid.has(mode)));
}
