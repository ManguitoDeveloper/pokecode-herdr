import { knownAgents, setShared, shared } from "herdr";

const KNOWN = "new-menu.agents";

const whereOf = (machine) => machine ?? "";

export function cachedAgents(machine) {
  return shared(KNOWN)?.[whereOf(machine)] ?? [];
}

export async function loadAgents(machine) {
  const agents = await knownAgents({ on: machine ?? null });
  setShared(KNOWN, { ...shared(KNOWN), [whereOf(machine)]: agents });
  return agents;
}
