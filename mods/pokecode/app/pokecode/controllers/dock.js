/** @import { PokeCode } from "../pokecode.js" */
import { setShared, focused, layout, panes, spaces } from "herdr";
import {
  wantsTerminal,
  settleLayout,
  DOCK_ID,
  dockPx,
  dockOf,
  pruneModes,
  withoutMode,
} from "../utils/tab-layout.js";
import { dockGeometry, dockSizes, DOCK_KEY } from "../../components/dock/dock.model.js";
import { DOCK_RETRY_MS, SWAP_TAIL_MS, TERMS_KEY } from "../pokecode.constants.js";
import { windowActive } from "../../../shared/lib/io/front.js";
import { shownLook } from "./look.js";
import { crumbOf } from "./active.js";
import { touch } from "./frame.js";

/** @param {PokeCode} shell */
export function dockSpan(shell) {
  if (!shell.dock.shown) return 0;
  return shell.dock.px;
}

/** @param {PokeCode} shell */
export function syncDock(shell, view) {
  const { dock } = shell;
  settleModes(shell, view);
  const wanted =
    dock.present &&
    wantsTerminal({ view, modes: shell.modes, open: shell.ui.open, page: shell.page });
  const now = Date.now();
  shell.gate = settleLayout(shell.gate, {
    scope: `${view.tab}|${shell.ui.open}|${shell.page}|${shell.modes[view.tab] ?? ""}`,
    wanted,
    now,
  });
  const target = shell.gate.terminal;
  if (!dock.present || target === dock.shown) {
    shell.dockAsk = null;
    return;
  }
  if (shell.dockAsk?.target === target && now - shell.dockAsk.at < DOCK_RETRY_MS) return;
  shell.dockAsk = { target, at: now };
  if (!target) {
    shell.write("layout.hide", { id: DOCK_ID });
    return;
  }
  shell.write("layout.show", { id: DOCK_ID });
  shell.write("layout.resize", { id: DOCK_ID, px: dockPx(shell.ui.width, fullWidth(shell)) });
}

/** @param {PokeCode} shell */
export function dockModel(shell, view, geo) {
  const { mode, style, frame, frames, reduceMotion } = shownLook(shell);
  return {
    look: { mode, style, frame, frames, reduceMotion },
    geo,
    front: windowActive(),
    kind: view.kind,
    page: shell.page,
    tabs: view.chips,
    crumb:
      view.terminal?.crumb ??
      crumbOf(shell, { meta: { cwd: terminalCwd(view) }, space: view.space }),
    facts: dockFacts(shell, view),
    ask: view.kind === "shell" && shell.pokecode.readOnlyHerdr !== true,
  };
}

/** @param {PokeCode} shell */
function dockGeo(shell) {
  const size = shell.sizeOf();
  if (!size || shell.look === null) return null;
  const { style, frame } = shownLook(shell);
  return dockGeometry({
    style,
    frame,
    chatWidth: shell.ui.width,
    window: { width: fullWidth(shell), height: size.height },
    left: size.width,
  });
}

/** @param {PokeCode} shell */
function syncPieces(shell, geo) {
  const sizes = dockSizes(geo);
  const text = JSON.stringify(sizes);
  if (text === shell.piecesSent) return;
  shell.piecesSent = text;
  for (const [id, px] of Object.entries(sizes)) shell.write("layout.resize", { id, px });
}

/** @param {PokeCode} shell */
export function syncBar(shell, view) {
  if (!shell.dock.shown) {
    shell.barSent = "";
    shell.piecesSent = "";
    shell.barModel = null;
    return;
  }
  const geo = dockGeo(shell);
  if (geo === null) return;
  syncPieces(shell, geo);
  shell.barModel = dockModel(shell, view, geo);
  publishDock(shell);
}

/** @param {PokeCode} shell */
export function publishDock(shell) {
  if (shell.barModel === null) return;
  const model = { ...shell.barModel, world: shell.backdrop };
  const text = JSON.stringify(model);
  if (text === shell.barSent) return;
  shell.barSent = text;
  setShared(DOCK_KEY, model);
}

/** @param {PokeCode} shell */
export function focusDock(shell, view) {
  const entering = shell.dockFocus.tab !== view.tab || !shell.dockFocus.shown;
  shell.dockFocus = { tab: view.tab, shown: true };
  if (!entering) return;
  const address = view.terminal?.address ?? view.shell?.address ?? null;
  if (address === null || focused()?.terminal === address) return;
  shell.write("pane.focus", { terminal: address });
}

/** @param {PokeCode} shell */
export function refreshDock(shell) {
  const next = dockOf(layout());
  if (shell.swapping && next.shown !== shell.dock.shown) shell.holdSwap(SWAP_TAIL_MS);
  shell.dock = next;
}

/** @param {PokeCode} shell */
function settleModes(shell, view) {
  const tabs = spaces().flatMap((space) => space.tabs.map((tab) => tab.id));
  let next = pruneModes(shell.modes, tabs);
  if (view.kind === "shell" || view.kind === "engine") next = withoutMode(next, view.tab);
  setModes(shell, next);
}

/** @param {PokeCode} shell */
export function setModes(shell, modes) {
  if (modes === shell.modes) return;
  shell.modes = modes;
  if (shell.pokecode.readOnlyHerdr !== true) setShared(TERMS_KEY, modes);
}

/** @param {PokeCode} shell */
function dockFacts(shell, view) {
  const chips = shell.termChips.current(terminalCwd(view));
  if (chips === null) return [];
  const facts = [];
  if (chips.runtime) facts.push({ id: "runtime", text: chips.runtime });
  if (chips.files > 0)
    facts.push({
      id: "changes",
      text: `${chips.files}`,
      added: chips.added,
      removed: chips.removed,
    });
  return facts;
}

function terminalCwd(view) {
  return view.terminal?.cwd ?? view.shell?.cwd ?? null;
}

/** @param {PokeCode} shell */
function fullWidth(shell) {
  const width = shell.sizeOf()?.width ?? 0;
  if (shell.dock.shown) return width + shell.dock.px;
  return width;
}

/** @param {PokeCode} shell */
export function refreshTermChips(shell) {
  if (!shell.dock.shown || !shell.clock.shown()) return;
  const view = shell.active();
  const cwd = terminalCwd(view);
  if (!cwd) return;
  const address = view.terminal?.address ?? view.shell?.address;
  const pane = panes().find((entry) => entry.terminal === address);
  const busy = shell.activity.busy(address, pane);
  if (!shell.termChips.due(cwd, busy)) return;
  shell.termChips.refresh(cwd, false, busy).then((changed) => {
    if (changed) touch(shell);
  });
}
