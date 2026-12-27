const URGENCY = Object.freeze({ idle: 0, done: 1, working: 2, blocked: 3 });
const ALIAS = Object.freeze({
  starting: "working",
  error: "blocked",
  closed: "idle",
  terminal: "idle",
});

export function normalStatus(status) {
  const word = Object.hasOwn(ALIAS, status) ? ALIAS[status] : status;
  return Object.hasOwn(URGENCY, word) ? word : "idle";
}

export function mostUrgent(...statuses) {
  return statuses
    .map(normalStatus)
    .reduce((top, next) => (URGENCY[next] > URGENCY[top] ? next : top), "idle");
}

export function busyLeads(helpers = [], terminals = []) {
  const live = terminals.filter((terminal) => terminal.state === "live");
  const parents = new Map(
    live
      .filter((terminal) => typeof terminal.parent === "string")
      .map((terminal) => [terminal.address, terminal.parent])
  );
  const busy = new Set();
  const climb = (address) => {
    let at = address;
    while (typeof at === "string" && !busy.has(at)) {
      busy.add(at);
      at = parents.get(at);
    }
  };
  for (const helper of helpers) if (helper.status === "working") climb(helper.lead);
  for (const terminal of live)
    if (normalStatus(terminal.status) === "working") climb(parents.get(terminal.address));
  return busy;
}

export function markOf(status, busy) {
  if (busy) return mostUrgent(status, "working");
  return normalStatus(status);
}
