import { createClock } from "../../../shared/lib/clock/clock.js";
import { createOneShot } from "../../../shared/lib/clock/one-shot.js";
import { createMarkPool } from "../../../shared/ui/mascot/controllers/marks.js";
import { SCALE } from "../components/agents/agents.js";

function wantedOf(rows, reduceMotion) {
  const wanted = new Map();
  if (reduceMotion) return wanted;
  for (const row of rows) {
    if (row.face.kind !== "mascot") continue;
    const props = {
      mascot: row.face.mascot,
      status: row.mark,
      scale: SCALE,
      reduceMotion: false,
      clockKey: `agent-${row.key}`,
    };
    wanted.set(row.key, { sig: [row.mark, row.face.mascot], props });
  }
  return wanted;
}

export function createMarks(host, clock = createClock()) {
  const pool = createMarkPool(host);
  const shot = createOneShot((ms, run) => host.timer.after(ms, run), { clock });
  let wanted = new Map();
  let held = "";
  let stale = false;
  let broken = false;

  function settle(cx) {
    const errors = [];
    const reshaped = pool.sync(cx, wanted, (error) => errors.push(error));
    stale = errors.length > 0;
    if (reshaped) cx.notify();
    if (stale && !broken) console.error(errors[0]);
    broken = stale;
  }

  return {
    entity: pool.entity,
    size: pool.size,
    note(rows, reduceMotion) {
      wanted = wantedOf(rows, reduceMotion);
      const key = JSON.stringify([...wanted].map(([id, next]) => [id, ...next.sig]));
      const changed = key !== held;
      held = key;
      stale ||= changed;
      if (changed || shot.late() > 0) shot.queue(settle);
    },
    retry() {
      if (stale && clock.shown()) shot.queue(settle);
    },
  };
}
