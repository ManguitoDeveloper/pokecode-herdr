export const BAR = 36;
const SAMPLES_PER_TILE = 8;
const COLLINEAR = 1e-6;
const DIR_ROWS = [2, 1, 0, 7, 6, 5, 4, 3];
const TRAINER_ROWS = [2, 0, 6, 4];
const NEIGHBOURS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
];

export function zone(size, area = null) {
  if (area !== null)
    return { x: area.left, y: area.top, w: Math.max(0, area.width), h: Math.max(0, area.height) };
  return { x: 0, y: BAR, w: Math.max(0, size.width), h: Math.max(0, size.height - BAR) };
}

function octant(dx, dy, parts) {
  const turn = Math.round(Math.atan2(dy, dx) / ((Math.PI * 2) / parts));
  return ((turn % parts) + parts) % parts;
}

export function dirRow(dx, dy) {
  if (dx === 0 && dy === 0) return 0;
  return DIR_ROWS[octant(dx, dy, 8)];
}

export function trainerRow(dx, dy) {
  if (dx === 0 && dy === 0) return 0;
  return TRAINER_ROWS[octant(dx, dy, 4)];
}

export function layoutOf(maps, index) {
  const entry = maps.maps[index] ?? {};
  const { cols = maps.cols, rows = maps.rows, camp = maps.camp, bush, covered } = entry;
  return { ...maps, cols, rows, camp, ...(bush && { bush }), ...(covered && { covered }) };
}

export function createMask(maps, index) {
  const { cols, rows, tile } = layoutOf(maps, index);
  const cells = new Uint8Array(cols * rows);
  maps.maps[index].walk.slice(0, rows).forEach((line, row) => {
    for (let col = 0; col < cols; col++) cells[row * cols + col] = line[col] === "1" ? 1 : 0;
  });
  return { cols, rows, tile, cells };
}

export function within(rect, point) {
  return (
    point.x >= rect.x && point.y >= rect.y && point.x < rect.x + rect.w && point.y < rect.y + rect.h
  );
}

export function overlap(a, b) {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x),
    h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y),
  };
}

export function limitMask(mask, region, keep) {
  const cells = new Uint8Array(mask.cells.length);
  for (let row = 0; row < mask.rows; row++) {
    for (let col = 0; col < mask.cols; col++) {
      const at = row * mask.cols + col;
      if (mask.cells[at] !== 1) continue;
      const center = tileCenter(mask, [col, row]);
      if (within(region, center) || within(keep, center)) cells[at] = 1;
    }
  }
  return { ...mask, cells };
}

export function bounds(mask) {
  return { x: 0, y: 0, w: mask.cols * mask.tile, h: mask.rows * mask.tile };
}

export function contains(mask, point) {
  const box = bounds(mask);
  return point.x >= box.x && point.y >= box.y && point.x < box.x + box.w && point.y < box.y + box.h;
}

export function tileOf(grid, point) {
  return [Math.floor(point.x / grid.tile), Math.floor(point.y / grid.tile)];
}

/**
 * @param {{ tile: number }} grid
 * @param {number[]} tile
 */
export function tileCenter(grid, [col, row]) {
  return { x: (col + 0.5) * grid.tile, y: (row + 0.5) * grid.tile };
}

function open(mask, col, row) {
  if (col < 0 || row < 0 || col >= mask.cols || row >= mask.rows) return false;
  return mask.cells[row * mask.cols + col] === 1;
}

export function walkable(mask, point) {
  const [col, row] = tileOf(mask, point);
  return open(mask, col, row);
}

export function clear(mask, from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (mask.tile / SAMPLES_PER_TILE)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (!walkable(mask, { x: from.x + dx * t, y: from.y + dy * t })) return false;
  }
  return true;
}

function search(mask, start, goal) {
  const { cols, rows } = mask;
  const from = start[1] * cols + start[0];
  const to = goal[1] * cols + goal[0];
  const parent = new Int32Array(cols * rows).fill(-1);
  parent[from] = from;
  const queue = [from];
  for (let head = 0; head < queue.length; head++) {
    const current = queue[head];
    if (current === to) {
      const path = [to];
      for (let at = to; at !== from; at = parent[at]) path.push(parent[at]);
      return path.reverse().map((index) => [index % cols, Math.floor(index / cols)]);
    }
    const col = current % cols;
    const row = Math.floor(current / cols);
    for (const [dc, dr] of NEIGHBOURS) {
      const nextCol = col + dc;
      const nextRow = row + dr;
      if (!open(mask, nextCol, nextRow)) continue;
      if (dc !== 0 && dr !== 0 && !(open(mask, nextCol, row) && open(mask, col, nextRow))) continue;
      const next = nextRow * cols + nextCol;
      if (parent[next] !== -1) continue;
      parent[next] = current;
      queue.push(next);
    }
  }
  return null;
}

export function route(mask, from, to) {
  if (!contains(mask, from) || !walkable(mask, to)) return null;
  if (from.x === to.x && from.y === to.y) return [];
  const path = search(mask, tileOf(mask, from), tileOf(mask, to));
  if (!path) return null;
  const nodes = [from, ...path.slice(1, -1).map((tile) => tileCenter(mask, tile)), to];
  const legs = [];
  let anchor = 0;
  while (anchor < nodes.length - 1) {
    let far = anchor + 1;
    while (far + 1 < nodes.length && clear(mask, nodes[anchor], nodes[far + 1])) far++;
    legs.push(nodes[far]);
    anchor = far;
  }
  return legs;
}

function turning(a, b, c) {
  const ax = b.x - a.x;
  const ay = b.y - a.y;
  const bx = c.x - b.x;
  const by = c.y - b.y;
  return (
    ax * bx + ay * by <= 0 ||
    Math.abs(ax * by - ay * bx) > COLLINEAR * Math.hypot(ax, ay) * Math.hypot(bx, by)
  );
}

function shorter(a, b, length) {
  return Math.hypot(b.x - a.x, b.y - a.y) < length;
}

function foldable(mask, at, stop, next, length) {
  if (!turning(at, stop, next)) return true;
  return shorter(at, stop, length) && clear(mask, at, next);
}

export function tidy(mask, from, legs, keep) {
  const out = [];
  let at = from;
  legs.forEach((stop, index) => {
    const next = legs[index + 1];
    if (next !== undefined && !keep.has(stop) && foldable(mask, at, stop, next, mask.tile)) return;
    out.push(stop);
    at = stop;
  });
  return dropShortTail(mask, from, out, keep);
}

function dropShortTail(mask, from, legs, keep) {
  const out = [...legs];
  while (out.length >= 2) {
    const last = out[out.length - 1];
    const prior = out[out.length - 2];
    const before = out[out.length - 3] ?? from;
    if (keep.has(prior) || !shorter(prior, last, mask.tile) || !clear(mask, before, last)) break;
    out.splice(out.length - 2, 1);
  }
  return out;
}

export function nearestWalkable(mask, point) {
  if (walkable(mask, point)) return { x: point.x, y: point.y };
  let best = null;
  let bestDistance = Infinity;
  for (let row = 0; row < mask.rows; row++) {
    for (let col = 0; col < mask.cols; col++) {
      if (!open(mask, col, row)) continue;
      const center = tileCenter(mask, [col, row]);
      const distance = (center.x - point.x) ** 2 + (center.y - point.y) ** 2;
      if (distance < bestDistance) {
        best = center;
        bestDistance = distance;
      }
    }
  }
  return best;
}

function cellsIn(mask, area) {
  const found = [];
  const first = [Math.floor(area.x / mask.tile) - 1, Math.floor(area.y / mask.tile) - 1];
  const last = [
    Math.floor((area.x + area.w) / mask.tile) + 1,
    Math.floor((area.y + area.h) / mask.tile) + 1,
  ];
  for (let row = Math.max(0, first[1]); row <= Math.min(mask.rows - 1, last[1]); row++) {
    for (let col = Math.max(0, first[0]); col <= Math.min(mask.cols - 1, last[0]); col++) {
      if (!open(mask, col, row)) continue;
      const center = tileCenter(mask, [col, row]);
      const inside =
        center.x >= area.x &&
        center.y >= area.y &&
        center.x < area.x + area.w &&
        center.y < area.y + area.h;
      if (inside) found.push(center);
    }
  }
  return found;
}

export function pick(mask, area, rand) {
  const candidates = cellsIn(mask, area);
  if (candidates.length === 0) return null;
  return candidates[Math.floor(rand() * candidates.length)];
}

export function campSlots(maps) {
  return maps.camp.spots ?? maps.camp.slots.map((tile) => tileCenter(maps, tile));
}

export function campRooms(maps) {
  return maps.camp.rooms ?? null;
}

export function trainerSpots(maps) {
  return maps.camp.trainerSpots ?? maps.camp.trainers.map((tile) => tileCenter(maps, tile));
}

export function campExit(maps) {
  return maps.camp.exitSpot ?? tileCenter(maps, maps.camp.exit);
}

export function campRect(maps) {
  const [col, row, w, h] = maps.camp.rect;
  return { x: col * maps.tile, y: row * maps.tile, w: w * maps.tile, h: h * maps.tile };
}
