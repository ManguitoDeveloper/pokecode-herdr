import { spaceFolder } from "../../../shared/utils/space-folder.js";

export function benchRootOf(space, panes) {
  if (space === null) return { space: null, root: "" };
  if (space.machine !== null) return { space: space.id, root: "" };
  return { space: space.id, root: spaceFolder(space, panes) };
}

export const ROOT_RECHECK_MS = 250;
export const ROOT_SETTLE_MS = 600;

/**
 * @param {{ read: () => { space: string | null, root: string }, now?: () => number }} deps
 */
export function createBenchRoot({ read, now = Date.now }) {
  let shown = null;
  let checkedAt = -Infinity;
  let pending = null;
  let since = 0;

  const adopt = (next) => {
    shown = next;
    pending = null;
    return shown.root;
  };

  return {
    current() {
      const at = now();
      if (shown !== null && at - checkedAt < ROOT_RECHECK_MS) return shown.root;
      checkedAt = at;
      const next = read();
      if (shown === null || next.space !== shown.space) return adopt(next);
      if (next.root === shown.root) {
        pending = null;
        return shown.root;
      }
      if (pending !== next.root) {
        pending = next.root;
        since = at;
        return shown.root;
      }
      if (at - since >= ROOT_SETTLE_MS) return adopt(next);
      return shown.root;
    },
  };
}
