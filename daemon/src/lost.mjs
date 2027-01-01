const IN_FLIGHT_STATES = Object.freeze(["starting", "working", "blocked"]);

export function markLost(rec, at, turning = false) {
  const waiting = rec.queued !== undefined;
  const queued = rec.queued ?? rec.lost?.queued ?? 0;
  const cut = turning || rec.turning === true || IN_FLIGHT_STATES.includes(rec.state);
  delete rec.turning;
  delete rec.queued;
  if (!cut && !waiting) return false;
  rec.lost = { at, sent: rec.state !== "starting", ...(queued > 0 && { queued }) };
  return true;
}

export function noteTurn(rec, turning) {
  if ((rec.turning === true) === turning) return false;
  if (turning) {
    rec.turning = true;
    return true;
  }
  delete rec.turning;
  return true;
}

export function noteQueued(rec, count) {
  if (count === 0) {
    delete rec.queued;
    return;
  }
  rec.queued = count;
}

export function restInFlight(chats, at) {
  let marked = 0;
  for (const rec of Object.values(chats)) {
    if (!markLost(rec, at)) continue;
    rec.state = "idle";
    marked += 1;
  }
  return marked;
}

export const lostOf = (rec) => (rec.lost ? { lost: { ...rec.lost } } : {});
