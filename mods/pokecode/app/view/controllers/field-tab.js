import { createClock } from "../../../shared/lib/clock/clock.js";
import { shellPane } from "../../../features/terminal/controllers/shell.js";

export const PLAIN_AFTER_MS = 5000;

const SPACE_PREFIX = "space:";

export function spaceKey(space) {
  return `${SPACE_PREFIX}${space.id}`;
}

export function plainTabIds(spaces, panes, files, claude = new Set()) {
  const mixed = new Set(
    panes
      .filter((pane) => !(shellPane(pane, files, claude) && pane.status === null))
      .map((pane) => pane.tab)
  );
  const terminals = new Set(panes.map((pane) => pane.tab));
  const plain = new Set();
  for (const space of spaces) {
    for (const tab of space.tabs) {
      if (terminals.has(tab.id) && !mixed.has(tab.id)) plain.add(tab.id);
    }
  }
  return plain;
}

export function liveKeys(spaces, held) {
  const live = new Set();
  for (const space of spaces) {
    live.add(spaceKey(space));
    for (const tab of space.tabs) {
      if (!held.has(tab.id)) live.add(tab.id);
    }
  }
  return live;
}

export function createFieldTabs({ now = createClock().now } = {}) {
  const lastAgent = new Map();
  const since = new Map();

  function observe(plain) {
    const at = now();
    for (const id of plain) {
      if (!since.has(id)) since.set(id, at);
    }
    for (const id of [...since.keys()]) {
      if (!plain.has(id)) since.delete(id);
    }
  }

  function pick(spaces, plain) {
    observe(plain);
    const space = spaces.find((item) => item.active);
    const shown = space?.tabs.find((tab) => tab.active) ?? null;
    if (shown === null) return null;
    if (!plain.has(shown.id)) {
      lastAgent.set(space.id, shown.id);
      return shown.id;
    }
    const remembered = space.tabs.find(
      (tab) => tab.id === lastAgent.get(space.id) && !plain.has(tab.id)
    );
    const fallback = remembered ?? space.tabs.find((tab) => !plain.has(tab.id));
    if (fallback !== undefined) return fallback.id;
    return spaceKey(space);
  }

  function held() {
    const at = now();
    return new Set(
      [...since].filter(([, first]) => at - first >= PLAIN_AFTER_MS).map(([id]) => id)
    );
  }

  return { pick, held };
}
