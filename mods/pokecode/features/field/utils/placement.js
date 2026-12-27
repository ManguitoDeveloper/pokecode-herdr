import { INSTANT } from "../../../shared/ui/glass.js";
import { MOTION } from "../../../shared/theme/tokens.js";

const STEP_PX = 8;
const MAX_SAMPLES = 160;
const SEARCH_STEPS = 12;
const EDGE_MS = 1;
const MAX_PLANS = 12;
const TRACKS = new WeakMap();

function sideOf(state) {
  return state.split("|")[0];
}

function stateOf(place) {
  return place === null ? "none" : `${place.below}|${place.clamp}`;
}

function firstChange(before, after, from, stateAt) {
  let [low, high] = [before, after];
  for (let step = 0; step < SEARCH_STEPS; step++) {
    const mid = (low + high) / 2;
    const same = stateAt(mid) === from;
    if (same) low = mid;
    if (!same) high = mid;
  }
  return high;
}

function cutsOf({ spotAt, placeAt, start, end }) {
  const [a, b] = [spotAt(start), spotAt(end)];
  const samples = Math.min(
    MAX_SAMPLES,
    Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / STEP_PX))
  );
  const stateAt = (t) => stateOf(placeAt(spotAt(t)));
  const cuts = [];
  let [last, lastState] = [start, stateAt(start)];
  for (let index = 1; index <= samples; index++) {
    const t = start + ((end - start) * index) / samples;
    const state = stateAt(t);
    if (state !== lastState)
      cuts.push({ at: firstChange(last, t, lastState, stateAt), from: lastState, to: state });
    [last, lastState] = [t, state];
  }
  return cuts;
}

function offsetOf(place) {
  return place === null ? null : { left: place.left, top: place.top };
}

function slides(first, last) {
  return first !== null && last !== null && (first.left !== last.left || first.top !== last.top);
}

function segmentsOf(args) {
  const { spotAt, placeAt, start, end } = args;
  const cuts = cutsOf(args);
  const bounds = [start, ...cuts.map((cut) => cut.at), end];
  return bounds.slice(0, -1).map((t0, index) => {
    const t1 = bounds[index + 1];
    const first = placeAt(spotAt(Math.min(t1, t0 + EDGE_MS)));
    const last = placeAt(spotAt(Math.max(t0, t1 - EDGE_MS)));
    const cut = cuts[index - 1];
    const [one, two] = [offsetOf(first), offsetOf(last)];
    const jumped = cut !== undefined && sideOf(cut.from) !== sideOf(cut.to) && slides(one, two);
    return { t0, t1, first: one, last: two, jumped, glide: null };
  });
}

function planFor(leg, part, sig, args) {
  let plans = TRACKS.get(leg);
  if (plans === undefined) {
    plans = new Map();
    TRACKS.set(leg, plans);
  }
  const key = `${part}|${leg.start}|${leg.end}|${sig}`;
  const kept = plans.get(key);
  if (kept !== undefined) return kept;
  if (plans.size >= MAX_PLANS) plans.clear();
  const plan = segmentsOf(args);
  plans.set(key, plan);
  return plan;
}

function marksOf(plan, now) {
  const marks = [];
  plan.forEach((seg, index) => {
    if (index > 0) marks.push(seg.t0);
    if (seg.jumped) marks.push(seg.t0 + MOTION.syncMs);
  });
  return marks.filter((at) => at > now);
}

function emission(seg, now) {
  if (seg.jumped && now < seg.t0 + MOTION.syncMs) return { offset: seg.first, glide: INSTANT };
  if (seg.glide === null) {
    seg.glide = Object.freeze({ duration: Math.max(1, seg.t1 - now), easing: "linear" });
  }
  return { offset: seg.last, glide: seg.glide };
}

/**
 * @param {{ leg: any, part: string, now: number, deps: any, fresh?: boolean, spotAt: (t: number) => { x: number, y: number }, placeAt: (spot: { x: number, y: number }) => any, motion: boolean, marks: number[] }} input
 */
export function trackOf({
  leg,
  part,
  now,
  deps,
  spotAt,
  placeAt,
  motion,
  fresh = false,
  marks = [],
}) {
  const place = placeAt(spotAt(now));
  if (!motion) return { place, glide: null };
  if (!leg || now >= leg.end) return { place, glide: INSTANT };
  const plan = planFor(leg, part, JSON.stringify(deps), {
    spotAt,
    placeAt,
    start: leg.start,
    end: leg.end,
  });
  if (fresh) for (const one of plan) one.glide = null;
  const seg = plan.find((one) => now < one.t1) ?? plan[plan.length - 1];
  marks.push(...marksOf(plan, now));
  if (place === null || seg.first === null || seg.last === null)
    return { place: null, glide: null };
  const { offset, glide } = emission(seg, now);
  return { place: { ...place, ...offset }, glide };
}
