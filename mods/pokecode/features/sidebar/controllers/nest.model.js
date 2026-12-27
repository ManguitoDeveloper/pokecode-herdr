export const TREE_MIDDLE = "├─";
export const TREE_LAST = "└─";

const isMain = (row) => Boolean(row.git) && !row.git.linked;
const isLinked = (row) => Boolean(row.git) && row.git.linked;

export function nestWorktrees(spaces) {
  const mains = new Set(spaces.filter(isMain).map((row) => row.git.repo));
  const nested = (row) => isLinked(row) && mains.has(row.git.repo);
  const kidsByRepo = new Map();
  for (const row of spaces.filter(nested)) {
    kidsByRepo.set(row.git.repo, [...(kidsByRepo.get(row.git.repo) ?? []), row]);
  }
  const placed = new Set();
  const out = [];
  for (const row of spaces) {
    if (nested(row)) continue;
    const owns = isMain(row) && !placed.has(row.git.repo);
    const kids = owns ? (kidsByRepo.get(row.git.repo) ?? []) : [];
    if (owns) placed.add(row.git.repo);
    out.push({ ...row, tree: null, depth: 0, parent: null, kids: kids.length });
    kids.forEach((kid, n) => {
      const last = n === kids.length - 1;
      out.push({ ...kid, tree: last ? TREE_LAST : TREE_MIDDLE, depth: 1, parent: row.id, kids: 0 });
    });
  }
  return out;
}

export function planMoves(order, target) {
  const list = [...order];
  const moves = [];
  target
    .filter((id) => list.includes(id))
    .forEach((id, index) => {
      const from = list.indexOf(id);
      if (from === index) return;
      moves.push({ id, index: index + 1 });
      list.splice(index, 0, list.splice(from, 1)[0]);
    });
  return moves;
}

export function createArrivals(initial, graceMs = 1500) {
  const shown = new Set(initial);
  const born = new Map();
  return {
    admit(rows, now) {
      const ids = new Set(rows.map((row) => row.id));
      for (const id of [...born.keys()]) if (!ids.has(id)) born.delete(id);
      for (const id of [...shown]) if (!ids.has(id)) shown.delete(id);
      for (const row of rows) {
        if (shown.has(row.id)) continue;
        const since = born.get(row.id) ?? now;
        born.set(row.id, since);
        if (row.git !== undefined || now - since > graceMs) shown.add(row.id);
      }
      return rows.filter((row) => shown.has(row.id));
    },
    waiting: (rows) => rows.some((row) => !shown.has(row.id)),
  };
}
