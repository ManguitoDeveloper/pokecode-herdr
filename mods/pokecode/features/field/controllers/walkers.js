import { createBatch } from "../../../shared/lib/clock/one-shot.js";
import { createPool } from "../../../shared/utils/retained-pool.js";
import { WalkerView } from "../components/walker-layer.js";
import { walking } from "../utils/bodies.js";
import { footDepth } from "../utils/cover.js";

const keyOf = (item) => `${item.kind}:${item.key}`;

const trainerSig = (trainer, now) => `${trainer.row}|${walking(trainer, now)}`;

const followerSig = (follower, now, { animated, windowActive }) =>
  `${follower.row}|${follower.species}|${follower.hidden}|${walking(follower, now)}|${animated}|${windowActive}`;

const STILL = { animated: false, windowActive: false, grid: null, atEnd: false };

const depthSig = (actor, now, { grid, atEnd }) =>
  grid?.bush && !actor.hidden ? `|${footDepth(grid, actor, now, atEnd)}` : "";

const hopping = (creature, now) => creature.held === null && now < creature.hopUntil;

function creatureSig(creature, now) {
  const { mode, row, beat, held } = creature;
  const walks = walking(creature, now);
  return `${mode}|${row}|${beat?.anim}|${beat?.row}|${held !== null}|${walks}|${hopping(creature, now)}`;
}

const lookKey = ({ layers, width, height, hop, springs, cut }) => {
  const covered = cut === undefined ? "" : `|cut ${cut}`;
  return `${width}x${height}|${hop ?? 0}|${springs === true}|${layers.join("|")}${covered}`;
};

function dress(slot, { cut, cutAt, mark }) {
  if (cutAt !== undefined) return Object.assign(slot, { cut, cutAt, mark });
  delete slot.cut;
  delete slot.cutAt;
  delete slot.mark;
}

/**
 * @param {(ms: number, run: (cx: import("gpui-kit").AsyncContext) => void) => unknown} after
 * @param {Parameters<typeof createBatch>[1]} [watch]
 */
export function createWalkers(after, watch) {
  const slots = new Map();
  const fresh = new Set();
  const sigs = new Map();
  const pool = createPool(WalkerView, {
    onDrop: (key) => {
      slots.delete(key);
      batch.delete(key);
      sigs.delete(key);
    },
  });
  const batch = createBatch(after, watch, (cx, key) => {
    const entity = pool.entity(key);
    if (entity !== null) cx.notify(entity);
  });
  let emptied = false;
  let rim = new Set();

  function slotOf(key) {
    if (!slots.has(key)) {
      slots.set(key, {
        layers: [],
        width: 0,
        height: 0,
        look: "",
        hop: 0,
        hopping: false,
        springs: false,
        pick: null,
      });
    }
    return slots.get(key);
  }

  function restyle(id, now, hops) {
    const slot = slotOf(id);
    slot.hopping = hops;
    if (slot.pick === null) return false;
    slot.layers = slot.pick(now);
    if (slot.cutAt !== undefined) slot.cut = slot.cutAt(now);
    slot.look = lookKey(slot);
    return true;
  }

  return {
    sync(cx, herd, now, fx = [], flags = STILL) {
      const wanted = new Map();
      const result = { looked: false, rimmed: false };
      if (emptied) pool.sync(cx, new Map());
      emptied = false;
      fresh.clear();
      const want = (kind, key, sig, hops) => {
        const id = keyOf({ kind, key });
        if (sigs.get(id) !== sig) {
          fresh.add(id);
          if (restyle(id, now, hops)) {
            result.looked = true;
            if (rim.has(id)) result.rimmed = true;
          }
        }
        sigs.set(id, sig);
        wanted.set(id, { sig: [sig], props: { slot: slotOf(id) } });
      };
      const sigOf = (actor, own) => `${own}${depthSig(actor, now, flags)}`;
      for (const creature of herd.creatures.values()) {
        const own = creatureSig(creature, now);
        want("creature", creature.id, sigOf(creature, own), hopping(creature, now));
      }
      for (const trainer of herd.trainers.values())
        want("trainer", trainer.key, sigOf(trainer, trainerSig(trainer, now)), false);
      for (const follower of herd.followers.values())
        want("follower", follower.id, sigOf(follower, followerSig(follower, now, flags)), false);
      for (const key of fx) want("fx", key, "", false);
      pool.sync(cx, wanted);
      return result;
    },
    rim(items) {
      const joined = items.some((item) => typeof item.legEnd === "number" && !rim.has(keyOf(item)));
      rim = new Set(items.map(keyOf));
      return joined;
    },
    draw(item, pick = null) {
      const key = keyOf(item);
      const entity = pool.entity(key);
      if (entity === null) return null;
      const slot = slots.get(key);
      slot.pick = pick;
      slot.hop = item.hop ?? 0;
      slot.springs = item.springs ?? false;
      dress(slot, item);
      batch.retry();
      const look = lookKey(item);
      if (slot.look === look) return [entity];
      slot.look = look;
      slot.layers = item.layers;
      slot.width = item.width;
      slot.height = item.height;
      if (fresh.delete(key)) return [entity];
      batch.add(key);
      return [entity];
    },
    reset() {
      batch.reset();
      emptied = true;
    },
    retry: batch.retry,
    size: pool.size,
  };
}
