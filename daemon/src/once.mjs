const PENDING_KEPT = 500;
const DELIVERED_KEPT = 32;

export function noteDelivered(rec, { client, id }) {
  if (!client) return;
  rec.delivered = [...(rec.delivered ?? []), [client, id]].slice(-DELIVERED_KEPT);
}

export function forgetDelivered(rec, client) {
  rec.delivered = rec.delivered?.filter(([known]) => known !== client);
}

export const deliveredAs = (rec, client) =>
  rec.delivered?.find(([known]) => known === client)?.[1] ?? null;

const keyOf = (chat, client) => `${chat} ${client}`;

export function createOnce({ delivered }) {
  const taken = new Map();

  function run(chat, client, task) {
    if (client === undefined) return task();
    const key = keyOf(chat, client);
    const known = taken.get(key);
    if (known) return known.then((reply) => ({ ...reply, duplicate: true }));
    const before = delivered(chat, client);
    if (before !== null) return Promise.resolve({ id: before, queued: false, duplicate: true });
    const reply = task();
    taken.set(key, reply);
    if (taken.size > PENDING_KEPT) taken.delete(taken.keys().next().value);
    reply.catch(() => {
      if (taken.get(key) === reply) taken.delete(key);
    });
    return reply;
  }

  return { run, forget: (chat, client) => taken.delete(keyOf(chat, client)) };
}
