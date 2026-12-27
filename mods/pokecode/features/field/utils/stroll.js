import { trainerRow, walkable } from "../field.js";
import { talkOf } from "./talk.js";
import { CELL, RESIDENT, WALKER, apart, chainStart, place, walking, where } from "./bodies.js";
import { shelterBox } from "./outside.js";

const MARGIN_TILES = 3;
const STILL = new Set(["camp", "waking"]);
const FIRST_MS = [1500, 4500];
const STAND_MS = [3500, 9000];
const GLANCE_MS = [1600, 3200];
const BACK_MS = [1500, 4200];
const LOOK_MS = [900, 1800];
const RESUME_MS = 700;
const GLANCE_REACH = 130;
const RECENT = 3;
const BODY_SHARE = 0.65;
export const MAX_ROUTE = 340;
const MIN_ROUTE = CELL;
const FAR_WEIGHT = 0.15;
const NEAR_WEIGHT = 3;
const NEAR_SCALE = 90;
const QUARTER = 2;
const DIRECTIONS = 8;
const CAMERA = 0;
const SAMPLE = 3;
const QUIET_MS = [6000, 10000];
const WAIT_MS = 1000;
const STRAIGHT = 1e-6;
const ONWARD = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];
const NEAR = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];

function between(range, rand) {
  return Math.round(range[0] + rand() * (range[1] - range[0]));
}

/** @public */
export function legMs(from, to, pixelsPerSecond) {
  return Math.max(
    50,
    Math.round((Math.hypot(to.x - from.x, to.y - from.y) / pixelsPerSecond) * 1000)
  );
}

function halfWidth(kind, kinds) {
  return Math.max(RESIDENT.rx, ((kinds[kind]?.width ?? 0) / 2) * BODY_SHARE);
}

function roomOf(ctx, creature) {
  const camp = ctx.maps.camp;
  const index = camp.spots.findIndex(
    (spot) => spot.x === creature.home?.x && spot.y === creature.home?.y
  );
  return camp.rooms?.[index] ?? 1;
}

function obstacles(ctx) {
  const found = [];
  for (const creature of ctx.herd.creatures.values()) {
    if (!STILL.has(creature.mode) || creature.held) continue;
    const rx = Math.min(halfWidth(creature.kind, ctx.kinds), RESIDENT.rx * roomOf(ctx, creature));
    found.push({
      point: creature.pos,
      body: { rx: Math.max(RESIDENT.rx, rx), ry: RESIDENT.ry, cy: RESIDENT.cy },
    });
  }
  return found;
}

function openFeet(mask, x, y) {
  const col = Math.floor(x / mask.tile);
  const row = Math.floor(y / mask.tile);
  return (
    col >= 0 &&
    row >= 0 &&
    col < mask.cols &&
    row < mask.rows &&
    mask.cells[row * mask.cols + col] === 1
  );
}

function baseGrid(ctx) {
  const { maps, mask } = ctx;
  const [col, row, cols, rows] = maps.camp.rect;
  const tile = maps.tile;
  const sh = ctx.shelter;
  const left = Math.max(0, Math.min(col, sh ? sh.col : col) - MARGIN_TILES) * tile;
  const top = Math.max(0, Math.min(row, sh ? sh.row : row) - MARGIN_TILES) * tile;
  const right =
    Math.min(mask.cols, Math.max(col + cols, sh ? sh.col + sh.cols : 0) + MARGIN_TILES) * tile;
  const bottom =
    Math.min(mask.rows, Math.max(row + rows, sh ? sh.row + sh.rows : 0) + MARGIN_TILES) * tile;
  const width = Math.ceil((right - left) / CELL);
  const height = Math.ceil((bottom - top) / CELL);
  const origin = { x: col * tile, y: row * tile };
  const kit = maps.camp.walk;
  const shelter = shelterBox(ctx.shelter, tile);
  const open = new Uint8Array(width * height);
  const stand = new Uint8Array(width * height);
  for (const poi of maps.camp.pois ?? []) {
    for (const [di, dj] of NEAR) {
      const i = Math.floor((poi.x - left) / CELL) + di;
      const j = Math.floor((poi.y - top) / CELL) + dj;
      if (i >= 0 && j >= 0 && i < width && j < height) stand[j * width + i] = 1;
    }
  }
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const point = { x: left + i * CELL + CELL / 2, y: top + j * CELL + CELL / 2 };
      const inRect =
        point.x >= origin.x &&
        point.y >= origin.y &&
        point.x < origin.x + cols * tile &&
        point.y < origin.y + rows * tile;
      const free = inRect
        ? kit[Math.floor((point.y - origin.y) / CELL)]?.[
            Math.floor((point.x - origin.x) / CELL)
          ] === "1"
        : openFeet(mask, point.x, point.y) &&
          openFeet(mask, point.x - WALKER.rx, point.y) &&
          openFeet(mask, point.x + WALKER.rx, point.y);
      const sheltered =
        shelter !== null &&
        point.x >= shelter.x - WALKER.rx &&
        point.x < shelter.x + shelter.w + WALKER.rx &&
        point.y >= shelter.y &&
        point.y < shelter.y + shelter.h + CELL;
      open[j * width + i] = free && !sheltered ? 1 : 0;
    }
  }
  return { left, top, width, height, open, stand };
}

function clear(point, item) {
  const rx = WALKER.rx + item.body.rx + 2;
  const ry = WALKER.ry + item.body.ry + 2;
  if (
    Math.abs(point.x - item.point.x) >= rx ||
    Math.abs(point.y + WALKER.cy - (item.point.y + item.body.cy)) >= ry
  )
    return true;
  return apart(point, WALKER, item.point, item.body, 2);
}

function stampGrid(base, items) {
  const { left, top, width, height, stand } = base;
  const open = base.open.slice();
  for (const item of items) {
    const rx = WALKER.rx + item.body.rx + 2;
    const ry = WALKER.ry + item.body.ry + 2;
    const mid = item.point.y + item.body.cy - WALKER.cy;
    const from = [
      Math.max(0, Math.floor((item.point.x - rx - left) / CELL) - 1),
      Math.max(0, Math.floor((mid - ry - top) / CELL) - 1),
    ];
    const to = [
      Math.min(width - 1, Math.floor((item.point.x + rx - left) / CELL) + 1),
      Math.min(height - 1, Math.floor((mid + ry - top) / CELL) + 1),
    ];
    for (let j = from[1]; j <= to[1]; j++) {
      for (let i = from[0]; i <= to[0]; i++) {
        const at = j * width + i;
        if (open[at] === 0 || stand[at] === 1) continue;
        const point = { x: left + i * CELL + CELL / 2, y: top + j * CELL + CELL / 2 };
        if (!clear(point, item)) open[at] = 0;
      }
    }
  }
  return { left, top, width, height, open };
}

export function gridOf(ctx, base = baseGrid(ctx)) {
  return stampGrid(base, obstacles(ctx));
}

function cellOf(grid, point) {
  return [Math.floor((point.x - grid.left) / CELL), Math.floor((point.y - grid.top) / CELL)];
}

function isOpen(grid, i, j) {
  return (
    i >= 0 && j >= 0 && i < grid.width && j < grid.height && grid.open[j * grid.width + i] === 1
  );
}

function nearestOpen(grid, point) {
  const [ci, cj] = cellOf(grid, point);
  const found = NEAR.map(([di, dj]) => [ci + di, cj + dj]).find(([i, j]) => isOpen(grid, i, j));
  return found ?? null;
}

function clearLine(grid, a, b) {
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / SAMPLE));
  for (let n = 0; n <= steps; n++) {
    const [i, j] = cellOf(grid, {
      x: a.x + ((b.x - a.x) * n) / steps,
      y: a.y + ((b.y - a.y) * n) / steps,
    });
    if (!isOpen(grid, i, j)) return false;
  }
  return true;
}

function climb(heap, index) {
  for (let at = index; at > 0;) {
    const parent = (at - 1) >> 1;
    if (heap[parent][0] <= heap[at][0]) break;
    [heap[parent], heap[at]] = [heap[at], heap[parent]];
    at = parent;
  }
}

function sink(heap) {
  for (let at = 0; ;) {
    const left = at * 2 + 1;
    const right = left + 1;
    let least = at;
    if (left < heap.length && heap[left][0] < heap[least][0]) least = left;
    if (right < heap.length && heap[right][0] < heap[least][0]) least = right;
    if (least === at) return;
    [heap[least], heap[at]] = [heap[at], heap[least]];
    at = least;
  }
}

function pop(heap) {
  const top = heap[0];
  const last = heap.pop();
  if (heap.length > 0) {
    heap[0] = last;
    sink(heap);
  }
  return top;
}

function search(grid, from, to) {
  const { width, height } = grid;
  const cost = new Float64Array(width * height).fill(Infinity);
  const parent = new Int32Array(width * height).fill(-1);
  if (
    !isOpen(grid, to[0], to[1]) ||
    from[0] < 0 ||
    from[1] < 0 ||
    from[0] >= width ||
    from[1] >= height
  )
    return null;
  const start = from[1] * width + from[0];
  const goal = to[1] * width + to[0];
  const heap = [[0, start]];
  cost[start] = 0;
  while (heap.length > 0) {
    const [, current] = pop(heap);
    if (current === goal) break;
    const ci = current % width;
    const cj = Math.floor(current / width);
    for (const [di, dj] of ONWARD) {
      const i = ci + di;
      const j = cj + dj;
      if (!isOpen(grid, i, j)) continue;
      if (di !== 0 && dj !== 0 && !(isOpen(grid, ci + di, cj) && isOpen(grid, ci, cj + dj)))
        continue;
      const next = j * width + i;
      const through = cost[current] + Math.hypot(di, dj);
      if (through >= cost[next]) continue;
      cost[next] = through;
      parent[next] = current;
      heap.push([through + Math.hypot(to[0] - i, to[1] - j), next]);
      climb(heap, heap.length - 1);
    }
  }
  if (cost[goal] === Infinity) return null;
  const path = [goal];
  for (let at = goal; at !== start; at = parent[at]) {
    if (parent[at] < 0) return null;
    path.push(parent[at]);
  }
  return path.reverse().map((index) => [index % width, Math.floor(index / width)]);
}

export function routeOf(grid, from, to) {
  const start = nearestOpen(grid, from);
  const goal = nearestOpen(grid, to);
  if (goal === null) return null;
  const first = start ?? cellOf(grid, from);
  const cells = search(grid, first, goal);
  if (cells === null) return null;
  const nodes = [
    from,
    ...cells
      .slice(1, -1)
      .map(([i, j]) => ({ x: grid.left + i * CELL + CELL / 2, y: grid.top + j * CELL + CELL / 2 })),
    to,
  ];
  const legs = [];
  let anchor = 0;
  while (anchor < nodes.length - 1) {
    let far = anchor + 1;
    while (far + 1 < nodes.length && clearLine(grid, nodes[anchor], nodes[far + 1])) far++;
    legs.push(nodes[far]);
    anchor = far;
  }
  return legs;
}

function facing(row, steps) {
  return (((row + steps * QUARTER) % DIRECTIONS) + DIRECTIONS) % DIRECTIONS;
}

function neighbour(trainer, ctx) {
  let best = null;
  let near = GLANCE_REACH;
  for (const creature of ctx.herd.creatures.values()) {
    if (!STILL.has(creature.mode)) continue;
    const distance = Math.hypot(creature.pos.x - trainer.pos.x, creature.pos.y - trainer.pos.y);
    if (distance < near) {
      near = distance;
      best = creature;
    }
  }
  return best;
}

function standingBeats(trainer, poi, ctx, first) {
  const { rand } = ctx;
  const beats = [{ row: poi.row, ms: first ? between(FIRST_MS, rand) : between(STAND_MS, rand) }];
  const other = neighbour(trainer, ctx);
  const roll = rand();
  if (other !== null && roll < 0.55) {
    beats.push({
      row: trainerRow(other.pos.x - trainer.pos.x, other.pos.y - trainer.pos.y),
      ms: between(GLANCE_MS, rand),
    });
    beats.push({ row: poi.row, ms: between(BACK_MS, rand) });
  } else if (roll < 0.8) {
    const sign = rand() < 0.5 ? -1 : 1;
    beats.push({ row: facing(poi.row, sign), ms: between(LOOK_MS, rand) });
    beats.push({ row: poi.row, ms: between(BACK_MS, rand) });
  }
  return beats;
}

function claimed(trainer, ctx) {
  const taken = new Set();
  for (const other of ctx.herd.trainers.values()) {
    if (other !== trainer && other.target !== null) taken.add(other.target);
    if (other !== trainer && other.at !== null) taken.add(other.at);
  }
  return taken;
}

function leavingMascot(trainer, herd) {
  const mascot = [...herd.followers.values()].find((one) => one.lead === trainer.key);
  if (mascot === undefined || mascot.hidden) return () => true;
  const dx = mascot.pos.x - trainer.pos.x;
  const dy = mascot.pos.y - trainer.pos.y;
  return ({ poi }) => (poi.x - trainer.pos.x) * dx + (poi.y - trainer.pos.y) * dy <= 0;
}

function pickPoi(trainer, ctx, pois) {
  const taken = claimed(trainer, ctx);
  const options = pois
    .map((poi, index) => ({ poi, index }))
    .filter(
      ({ index }) => index !== trainer.at && !trainer.recent.includes(index) && !taken.has(index)
    );
  const pool =
    options.length > 0
      ? options
      : pois.map((poi, index) => ({ poi, index })).filter(({ index }) => index !== trainer.at);
  if (pool.length === 0) return null;
  const clearWay = pool.filter(leavingMascot(trainer, ctx.herd));
  const ahead = clearWay.length > 0 ? clearWay : pool;
  const weights = ahead.map(
    ({ poi }) =>
      FAR_WEIGHT +
      NEAR_WEIGHT * Math.exp(-Math.hypot(poi.x - trainer.pos.x, poi.y - trainer.pos.y) / NEAR_SCALE)
  );
  let roll = ctx.rand() * weights.reduce((sum, weight) => sum + weight, 0);
  const at = weights.findIndex((weight) => (roll -= weight) < 0);
  return ahead[at < 0 ? ahead.length - 1 : at].index;
}

function begin(trainer, beat, now) {
  trainer.row = beat.row;
  trainer.face = beat.row;
  trainer.nextAt = now + beat.ms;
}

function straight(from, to, next) {
  const ax = to.x - from.x;
  const ay = to.y - from.y;
  const bx = next.x - to.x;
  const by = next.y - to.y;
  return (
    ax * bx + ay * by > 0 &&
    Math.abs(ax * by - ay * bx) <= STRAIGHT * Math.hypot(ax, ay) * Math.hypot(bx, by)
  );
}

function runFrom(trainer) {
  const stops = [trainer.legs.shift()];
  while (trainer.legs.length > 0 && straight(trainer.pos, stops[stops.length - 1], trainer.legs[0]))
    stops.push(trainer.legs.shift());
  return stops;
}

function nextLeg(trainer, ctx) {
  const from = trainer.pos;
  const stops = runFrom(trainer);
  const to = stops[stops.length - 1];
  const start = chainStart(trainer.leg, ctx.now);
  trainer.leg = {
    from,
    to,
    start,
    end: start + legMs(from, to, ctx.trainerSpeed),
  };
  trainer.row = trainerRow(to.x - from.x, to.y - from.y);
  trainer.pos = to;
  trainer.nextAt = trainer.leg.end;
}

export function speechUntil(trainer, ctx) {
  const found = talkOf(ctx.says, trainer.key, ctx.now);
  if (found === null || ctx.now - found.at >= found.ms) return 0;
  return found.at + found.ms;
}

export function halt(trainer, ctx, until) {
  const stopped = walking(trainer, ctx.now);
  if (trainer.leg !== null || trainer.legs.length > 0) {
    place(trainer, where(trainer, ctx.now), "halt");
    trainer.pending = trainer.target !== null;
  }
  trainer.leg = null;
  trainer.legs = [];
  const turned = trainer.glance !== null && ctx.now < trainer.glance.until;
  const row = turned ? trainer.glance.row : CAMERA;
  trainer.halted = true;
  trainer.row = row;
  trainer.nextAt = until + RESUME_MS;
  return stopped;
}

export function lengthOf(from, legs) {
  let last = from;
  let total = 0;
  for (const leg of legs) {
    total += Math.hypot(leg.x - last.x, leg.y - last.y);
    last = leg;
  }
  return total;
}

export function gridKey(ctx) {
  return obstacles(ctx)
    .map(({ point, body }) => `${point.x},${point.y},${body.rx}`)
    .join("|");
}

function cachedBase(ctx) {
  const known = ctx.herd.base;
  if (known && known.maps === ctx.maps && known.mask === ctx.mask && known.shelter === ctx.shelter)
    return known.grid;
  const grid = baseGrid(ctx);
  ctx.herd.base = { maps: ctx.maps, mask: ctx.mask, shelter: ctx.shelter, grid };
  return grid;
}

function cachedGrid(ctx) {
  const key = gridKey(ctx);
  const known = ctx.herd.grid;
  if (
    known &&
    known.key === key &&
    known.maps === ctx.maps &&
    known.mask === ctx.mask &&
    known.shelter === ctx.shelter
  )
    return known.grid;
  const grid = gridOf(ctx, cachedBase(ctx));
  ctx.herd.grid = { key, maps: ctx.maps, mask: ctx.mask, shelter: ctx.shelter, grid };
  return grid;
}

export function openAt(ctx, point) {
  if (!ctx.maps.camp?.walk) return walkable(ctx.mask, point);
  const grid = cachedBase(ctx);
  return isOpen(grid, ...cellOf(grid, point));
}

function seeds(grid, point, ledge) {
  const [ci, cj] = cellOf(grid, point);
  const found = [];
  const span = Math.ceil(ledge / CELL);
  for (let j = cj - span; j <= cj + span; j++) {
    for (let i = ci - span; i <= ci + span; i++) {
      const length = Math.hypot(i - ci, j - cj) * CELL;
      if (length <= ledge && isOpen(grid, i, j)) found.push([length, j * grid.width + i]);
    }
  }
  return found;
}

function spread(grid, starts, limit) {
  const cost = new Map(starts.map(([length, at]) => [at, length]));
  const heap = [];
  const push = (length, at) => {
    heap.push([length, at]);
    climb(heap, heap.length - 1);
  };
  for (const [length, at] of starts) push(length, at);
  while (heap.length > 0) {
    const [length, at] = pop(heap);
    if (length > cost.get(at)) continue;
    const i = at % grid.width;
    const j = (at - i) / grid.width;
    for (const [di, dj] of ONWARD) {
      if (!isOpen(grid, i + di, j + dj)) continue;
      const through = length + Math.hypot(di, dj) * CELL;
      const next = (j + dj) * grid.width + i + di;
      if (through > limit || through >= (cost.get(next) ?? Infinity)) continue;
      cost.set(next, through);
      push(through, next);
    }
  }
  return cost;
}

/**
 * @param {{ x: number, y: number }} from
 * @param {{ ledge: number, limit: number }} within
 * @returns {((point: { x: number, y: number }) => number) | null}
 */
export function walkDistances(ctx, from, within) {
  const { ledge, limit } = within;
  if (!ctx.maps.camp?.walk) return null;
  const grid = cachedBase(ctx);
  const cost = spread(grid, seeds(grid, from, ledge), limit);
  return (point) => {
    const [i, j] = cellOf(grid, point);
    return isOpen(grid, i, j) ? (cost.get(j * grid.width + i) ?? Infinity) : Infinity;
  };
}

export function pathBetween(ctx, from, to) {
  if (!ctx.maps.camp?.walk) return null;
  return routeOf(cachedGrid(ctx), from, to);
}

function plan(trainer, ctx, pois, index) {
  const grid = cachedGrid(ctx);
  const legs = routeOf(grid, trainer.pos, pois[index]);
  if (legs === null || legs.length === 0) return false;
  const length = lengthOf(trainer.pos, legs);
  if (length < MIN_ROUTE || length > MAX_ROUTE) return false;
  trainer.target = index;
  trainer.pending = false;
  trainer.legs = legs;
  const wait = ctx.makeWay?.(trainer, legs, ctx) ?? 0;
  if (wait > 0) trainer.nextAt = ctx.now + wait;
  if (wait === 0) nextLeg(trainer, ctx);
  return true;
}

function arrive(trainer, ctx, pois) {
  const poi = pois[trainer.target];
  trainer.at = trainer.target;
  trainer.target = null;
  trainer.pending = false;
  trainer.recent = [...trainer.recent, trainer.at].slice(-RECENT);
  ctx.herd.quietUntil = ctx.now + between(QUIET_MS, ctx.rand);
  const [first, ...rest] = standingBeats(trainer, poi, ctx, false);
  trainer.beats = rest;
  begin(trainer, first, ctx.now);
}

function near(trainer, poi) {
  return Math.hypot(poi.x - trainer.pos.x, poi.y - trainer.pos.y) < MIN_ROUTE;
}

function mayWalk(trainer, ctx) {
  if (ctx.now < ctx.herd.quietUntil) return false;
  return [...ctx.herd.trainers.values()].every(
    (other) => other === trainer || other.target === null
  );
}

function choose(trainer, ctx, pois) {
  if (!mayWalk(trainer, ctx)) {
    trainer.nextAt = ctx.now + WAIT_MS;
    return false;
  }
  for (let attempt = 0; attempt < pois.length; attempt++) {
    const index = pickPoi(trainer, ctx, pois);
    if (index === null) return false;
    if (plan(trainer, ctx, pois, index)) return true;
    trainer.recent = [...trainer.recent, index].slice(-RECENT);
  }
  trainer.nextAt = ctx.now + between(STAND_MS, ctx.rand);
  return false;
}

function advance(trainer, ctx, pois) {
  const { now } = ctx;
  const hold = Math.max(trainer.turnUntil, speechUntil(trainer, ctx));
  if (now < hold) return halt(trainer, ctx, hold);
  if (trainer.halted) {
    trainer.halted = false;
    if (!trainer.pending) trainer.row = trainer.face;
  }
  if (walking(trainer, now)) return false;
  if (trainer.legs.length > 0) {
    if (now < trainer.nextAt) return false;
    nextLeg(trainer, ctx);
    return true;
  }
  trainer.leg = null;
  if (trainer.target !== null) {
    if (!trainer.pending) {
      arrive(trainer, ctx, pois);
      return true;
    }
    if (now < trainer.nextAt) return false;
    if (plan(trainer, ctx, pois, trainer.target)) return true;
    if (near(trainer, pois[trainer.target])) {
      arrive(trainer, ctx, pois);
      return true;
    }
    trainer.target = null;
    trainer.pending = false;
    return false;
  }
  if (now < trainer.nextAt) return false;
  const next = trainer.beats.shift();
  if (next) {
    begin(trainer, next, now);
    return true;
  }
  return choose(trainer, ctx, pois);
}

export function newStroll(now, rand) {
  return {
    leg: null,
    legs: [],
    face: 0,
    glance: null,
    target: null,
    at: null,
    recent: [],
    beats: [],
    pending: false,
    halted: false,
    nextAt: now + between(FIRST_MS, rand),
  };
}

function settleHome(trainer) {
  const away =
    trainer.leg !== null ||
    trainer.legs.length > 0 ||
    trainer.target !== null ||
    trainer.pos !== trainer.home;
  if (!away) return false;
  place(trainer, trainer.home, "reset");
  trainer.leg = null;
  trainer.legs = [];
  trainer.target = null;
  trainer.at = null;
  trainer.pending = false;
  trainer.beats = [];
  trainer.row = 0;
  trainer.face = 0;
  trainer.halted = false;
  trainer.glance = null;
  return true;
}

export function strollTrainers(herd, ctx) {
  const pois = ctx.maps.camp?.pois ?? [];
  let changed = false;
  if (!ctx.stroll) {
    for (const trainer of herd.trainers.values()) {
      if (settleHome(trainer)) changed = true;
    }
    return changed;
  }
  if (pois.length === 0 || !ctx.maps.camp?.walk) return false;
  for (const trainer of herd.trainers.values()) {
    if (advance(trainer, ctx, pois)) changed = true;
  }
  return changed;
}
