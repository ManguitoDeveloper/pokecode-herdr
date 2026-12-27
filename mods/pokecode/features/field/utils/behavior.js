const IDLE = "idle";
const DIRECTIONS = 8;
const QUARTER = 2;
const MIN_BEAT_MS = 300;

export const WEIGHTS = { walk: 5, pause: 2, look: 3, hop: 2, sit: 2, sniff: 2, emote: 1, visit: 2 };

const PULSE_MS = 220;

const FALLBACK = { pose: ["pose", "rotate"], attack: ["attack", "rotate"] };

const STEPS = {
  pause: [{ anim: IDLE, face: "keep", ms: [1000, 3000] }],
  look: [{ anim: IDLE, face: "turn", ms: [500, 900], turns: [2, 3] }],
  hop: [{ anim: IDLE, face: "keep", pulses: [2, 3], gap: [120, 260] }],
  sit: [{ anim: "sit", face: "down", loops: [3, 5], ms: [3000, 6000] }],
  sniff: [{ anim: "eat", face: "down", loops: [2, 3], ms: [1500, 2500] }],
  emote: [{ anim: "pose", face: "down", loops: [2, 3], ms: [1000, 1600] }],
  visit: [
    { anim: IDLE, face: "target", ms: [1200, 2000] },
    { anim: IDLE, face: "target", pulses: [1, 1], gap: [200, 200] },
  ],
  wake: [{ anim: IDLE, face: "down", pulses: [2, 2], gap: [200, 200] }],
};

function between(range, rand) {
  return range[0] + rand() * (range[1] - range[0]);
}

function count(range, rand) {
  return range[0] + Math.floor(rand() * (range[1] - range[0] + 1));
}

export function animFor(wanted, anims) {
  const chain = FALLBACK[wanted] ?? [wanted];
  return chain.find((name) => anims?.[name]) ?? IDLE;
}

export function choose({ last, neighbor, rand }) {
  const entries = Object.entries(WEIGHTS).filter(
    ([name]) => name !== last && (name !== "visit" || neighbor)
  );
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = rand() * total;
  for (const [name, weight] of entries) {
    roll -= weight;
    if (roll < 0) return name;
  }
  return entries[entries.length - 1][0];
}

function lengthOf(step, anim, anims, rand) {
  if (step.loops && anim !== IDLE)
    return Math.max(MIN_BEAT_MS, Math.round(count(step.loops, rand) * anims[anim].ms));
  return Math.round(between(step.ms, rand));
}

function rowsOf(step, row, target, rand) {
  if (step.face === "down") return [0];
  if (step.face === "target") return [target];
  if (step.face !== "turn") return [row];
  const sign = rand() < 0.5 ? -1 : 1;
  const turns = count(step.turns, rand);
  return Array.from(
    { length: turns },
    (_, index) => (((row + sign * QUARTER * (index + 1)) % DIRECTIONS) + DIRECTIONS) % DIRECTIONS
  );
}

function pulsesOf(step, anim, facing, rand) {
  return Array.from({ length: count(step.pulses, rand) }, () => [
    { anim, row: facing, ms: PULSE_MS, pulse: true },
    { anim, row: facing, ms: Math.round(between(step.gap, rand)) },
  ]).flat();
}

export function plan(name, { row, anims, rand, target = row }) {
  return STEPS[name].flatMap((step) => {
    const anim = animFor(step.anim, anims);
    return rowsOf(step, row, target, rand).flatMap((facing) => {
      if (step.pulses) return pulsesOf(step, anim, facing, rand);
      return [{ anim, row: facing, ms: lengthOf(step, anim, anims, rand) }];
    });
  });
}

export function beatFile(beat, anims) {
  const info = beat.anim === IDLE ? null : anims?.[beat.anim];
  if (!info) return `${IDLE}-${beat.row}.webp`;
  return `${beat.anim}-${info.dirs === 1 ? 0 : beat.row}.webp`;
}
