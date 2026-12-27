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

export function createMarks(host) {
  const pool = createMarkPool(host);
  let wanted = new Map();
  let held = "";
  let queued = false;

  function settle(cx) {
    queued = false;
    if (pool.sync(cx, wanted)) cx.notify();
  }

  return {
    entity: pool.entity,
    size: pool.size,
    note(rows, reduceMotion) {
      wanted = wantedOf(rows, reduceMotion);
      const key = JSON.stringify([...wanted].map(([id, next]) => [id, ...next.sig]));
      if (key === held) return;
      held = key;
      if (queued) return;
      queued = true;
      host.timer.after(0, settle);
    },
  };
}
