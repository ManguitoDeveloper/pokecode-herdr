import { clampChatWidth } from "../../../shared/ui/glass.js";
import { SIZES } from "../../../shared/theme/tokens.js";

export const DOCK_ID = "termcol";
export const HOLD_MS = 400;
export const ARRIVAL_WAIT_MS = 5000;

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

export function wantsTerminal({ view, visit, open, page, card = false }) {
  if (!open || page !== "chat" || view.tab === null) return false;
  if (view.kind === "shell") return !card;
  if (view.kind !== "claude") return false;
  return visit?.tab === view.tab;
}

const VISIT_OVER_KINDS = new Set(["shell", "engine"]);

function stillComing(visit, { view, open, page }, until) {
  if (!open || page !== "chat") return null;
  const from = visit.from ?? view.tab;
  if (view.tab !== null && view.tab !== from) return null;
  return { ...visit, from, until };
}

export function settleVisit(visit, { view, open, page, now }) {
  if (visit === null) return null;
  const until = visit.until ?? now + ARRIVAL_WAIT_MS;
  if (!visit.arrived && now >= until) return null;
  if (!open || page !== "chat" || view.tab !== visit.tab)
    return visit.arrived ? null : stillComing(visit, { view, open, page }, until);
  if (VISIT_OVER_KINDS.has(view.kind)) return null;
  if (visit.arrived) return visit;
  return { tab: visit.tab, auto: visit.auto, arrived: true };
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
