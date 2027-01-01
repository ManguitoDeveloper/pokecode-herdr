const WAITING = "blocked";

export function placeOf({ session, pane, tab }, places) {
  const found =
    places.find((place) => session && place.session === session) ??
    places.find((place) => pane && place.pane === pane) ??
    places.find((place) => tab && place.tab === tab);
  return found?.tab ?? null;
}

export function markSpace(space, tabs) {
  if (!space?.tabs.some((tab) => tabs.includes(tab.id))) return space;
  return {
    ...space,
    status: WAITING,
    tabs: space.tabs.map((tab) => (tabs.includes(tab.id) ? { ...tab, status: WAITING } : tab)),
  };
}

export const markAgents = (agents, tabs = []) =>
  tabs.length === 0
    ? agents
    : agents.map((agent) => (tabs.includes(agent.tab) ? { ...agent, status: WAITING } : agent));
