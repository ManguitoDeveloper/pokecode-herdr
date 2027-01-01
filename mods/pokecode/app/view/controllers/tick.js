/** @import PokeCodeView from "../view.js" */
import { spaces } from "herdr";
import { campRect } from "../../../features/field/field.js";
import { animated, teamOf, tickingHelpers } from "../../../features/field/controllers/herd.js";
import { namedHarnesses } from "../utils/harness-sessions.js";
import { clocked, pulse, syncBubbles } from "../../../features/field/utils/callout.js";
import { linesOf } from "../../../features/field/utils/order.js";
import { crossed, phaseOf, rankOf, stackOf } from "../../../features/field/utils/wake.js";
import { talkPulse } from "../../../features/field/utils/talk.js";
import { mapFor, prune, select } from "../../../features/field/controllers/world.js";
import { stalled } from "../../../features/field/utils/sync.js";
import { phase, settled, shouldWipe, shownTab } from "../../../features/transition/transition.js";
import { bump, settleSwitch } from "../../../shared/lib/io/stats.js";
import { reduced } from "../utils/reduced.js";
import { grid } from "../utils/viewport.js";
import { noteAgentTypes } from "./agent-types.js";
import { pruneOver } from "./creatures.js";
import { release, releaseFollow, strandedGrab } from "./grab.js";
import { enterFrozen, leaveFrozen, stepField, thaw } from "./focus-hold.js";
import { fieldLive, fieldTab, helpers, listed } from "./live.js";
import { resync } from "./resync.js";
import { walkMask } from "./walk-mask.js";
import { dropLostWipe } from "./wipe.js";
import { dropChoices } from "./world-choice.js";

/** @param {PokeCodeView} view */
function placement(view) {
  return { maps: view.maps, choices: view.stores.map.choices, pinned: view.pinned };
}

/** @param {PokeCodeView} view */
export function enter(view, tab, all, now) {
  release(view, false);
  view.focus = null;
  view.over.clear();
  view.lastTap = null;
  const { helpers: team } = teamOf(listed(view), tab, all, namedHarnesses(view.harnessFiles));
  const working = new Set(
    team.filter((helper) => helper.status === "working").map((helper) => helper.key)
  );
  leaveFrozen(view, now);
  view.world = select(view.book, tab, now, {
    ...placement(view),
    kits: view.kits.kits,
    campChoices: view.stores.camp.choices,
    kinds: view.cast,
    maxOut: view.config.look.maxOut,
    working,
    rand: Math.random,
  });
  enterFrozen(view);
  resync(view);
}

/** @param {PokeCodeView} view */
export function syncTab(view, cx, all, now) {
  const dropped = dropLostWipe(view);
  view.wipe = settled(view.wipe, now);
  const live = fieldLive(view);
  prune(view.book, live);
  dropChoices(view, live);
  if (view.mask !== null && (view.tab === null || view.tab === view.world.tab)) return dropped;
  if (
    dropped ||
    view.mask === null ||
    !shouldWipe(view.world.map, mapFor(view.book, view.tab, placement(view)), reduced(view))
  ) {
    view.enter(view.tab, all, now);
    return true;
  }
  return view.startWipe(cx, now);
}

/** @param {PokeCodeView} view */
export function noteTab(view) {
  view.tab = fieldTab(view) ?? view.tab;
  const shown = shownTab(spaces()) ?? view.shown;
  if (shown === view.shown) return;
  view.shown = shown;
  view.pc?.tabChanged();
}

/** @param {PokeCodeView} view */
export function noteCue(view) {
  const shown = shownTab(spaces());
  if (shown === null || shown === view.cued) return;
  const first = view.cued === null;
  view.cued = shown;
  if (!first) view.pc?.tabSwitched();
}

/** @param {PokeCodeView} view */
export function noteSettled(view) {
  settleSwitch(
    () =>
      view.cued === view.shown &&
      view.tab === view.world.tab &&
      phase(view.wipe, view.clock.now()) === "idle"
  );
}

/** @param {PokeCodeView} view */
function noteStall(view, now) {
  const shown = view.clock.shown();
  const late = stalled({ due: view.dueAt, now, shown, wasShown: view.wasShown });
  view.dueAt = null;
  view.wasShown = shown;
  if (late) resync(view);
  return late;
}

/** @param {PokeCodeView} view */
function stepInputs(view) {
  return {
    kinds: view.cast,
    maps: grid(view),
    mask: walkMask(view),
    fullMask: view.mask,
    trainerWalk: view.manifest?.trainer?.walk ?? null,
    maxOut: view.config.look.maxOut,
    says: view.says,
    stroll: view.config.look.stroll !== false && !reduced(view),
    shelter: view.world.shelter,
  };
}

function tally(ms, flags) {
  bump("advance", 1);
  bump("advance.ms", ms);
  for (const [name, on] of Object.entries(flags)) if (on) bump(`advance:${name}`);
}

/** @param {PokeCodeView} view */
export function advance(view, cx) {
  noteCue(view);
  if (!view.maps) return false;
  const started = view.clock.now();
  noteTab(view);
  const all = helpers(view);
  noteAgentTypes(view, all);
  view.onFloor = all.length;
  view.details = new Map(all.map((helper) => [helper.key, helper]));
  const now = view.clock.now();
  thaw(view, now);
  const resynced = noteStall(view, now);
  const moved = syncTab(view, cx, all, now);
  const { leads, helpers: team } = teamOf(
    listed(view),
    view.world.tab,
    all,
    namedHarnesses(view.harnessFiles)
  );
  const inputs = { ...stepInputs(view), helpers: team, leads };
  const lost = strandedGrab(view, now);
  const changed = stepField(view, now, inputs);
  const fx = (view.world.camp?.fx ?? []).map((_piece, index) => `fx${index}`);
  const flags = {
    animated: animated(view.herd),
    windowActive: view.windowActive,
    grid: grid(view),
    atEnd: reduced(view),
  };
  const looks = view.walkers.sync(cx, view.herd, now, fx, flags);
  view.tagViews.sync(cx, [...view.herd.creatures.keys()]);
  const noted = syncBubbles(view.bubbles, all, view.herd.creatures, now);
  const ticking = tickingHelpers(team, view.herd.creatures, {
    tags: view.config.look.tags,
    rect: campRect(grid(view)),
    cardId: view.cardId,
  });
  view.clocked = clocked(ticking);
  const phase = phaseOf(view.herd, now, view.camera?.follow ?? null);
  const beat = `${pulse(ticking, view.bubbles, now)}|${talkPulse(view.says, now)}|${phase}`;
  const ticked = beat !== view.pulse;
  view.pulse = beat;
  const stack = stackOf(view.herd, now, linesOf(grid(view), view.world.shelter));
  const reordered = crossed(view.stack, stack) || view.marks.some((at) => at <= now);
  const seen = looks.rimmed || (view.motionDebug !== null && looks.looked);
  const pruned = pruneOver(view);
  const named = view.projects.take();
  const followed = !moved && releaseFollow(view);
  tally(view.clock.now() - started, { moved, changed, ticked, looked: looks.looked });
  const draws = [
    resynced,
    moved,
    followed,
    changed,
    lost,
    noted,
    ticked,
    reordered,
    seen,
    pruned,
    named,
  ].some(Boolean);
  if (draws) view.stack = rankOf(stack);
  return draws;
}
