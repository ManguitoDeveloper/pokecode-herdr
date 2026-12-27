const MOVES = new Map([
  ["left", [0, -1]],
  ["right", [0, 1]],
  ["up", [-1, 0]],
  ["down", [1, 0]],
]);
const ACTIVATE = new Set(["enter", "space", " "]);

export function createNav({ cursor = null, focused = false } = {}) {
  const rows = [];
  const actions = new Map();
  const lineOf = new Map();
  let lines = 0;
  let current = null;
  return {
    rows,
    actions,
    lineOf,
    row() {
      rows.push([]);
      current = null;
    },
    line(build) {
      rows.push([]);
      current = lines;
      lines += 1;
      return build();
    },
    add(id, activate) {
      if (rows.length === 0) rows.push([]);
      rows.at(-1).push(id);
      actions.set(id, activate);
      if (current !== null) lineOf.set(id, current);
      return focused && cursor === id;
    },
  };
}

function locate(rows, cursor) {
  for (let row = 0; row < rows.length; row += 1) {
    const col = rows[row].indexOf(cursor);
    if (col >= 0) return { row, col };
  }
  return null;
}

function nearest(ids, cursor) {
  const want = String(cursor ?? "").split("-");
  let best = ids[0];
  let bestScore = -1;
  for (const id of ids) {
    const have = id.split("-");
    let score = 0;
    while (score < want.length && score < have.length && want[score] === have[score]) score += 1;
    if (score > bestScore) {
      best = id;
      bestScore = score;
    }
  }
  return best;
}

const clamp = (value, size) => Math.min(size - 1, Math.max(0, value));

export function keyStep(rows, cursor, keystroke) {
  const flat = rows.filter((row) => row.length > 0);
  if (flat.length === 0) return null;
  const at = locate(flat, cursor);
  const move = MOVES.get(keystroke);
  if (move === undefined && !ACTIVATE.has(keystroke)) return null;
  if (at === null) return { cursor: nearest(flat.flat(), cursor), activate: false };
  if (move === undefined) return { cursor, activate: true };
  const row = clamp(at.row + move[0], flat.length);
  const col = clamp(at.col + move[1], flat[row].length);
  return { cursor: flat[row][col], activate: false };
}
