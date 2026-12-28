import { tileOf } from "../field.js";
import { CELL, RESIDENT, TRAINER, WALKER, apart, flood } from "./bodies.js";
import { doorOf, doorPath } from "./shelter.js";

const SAMPLE = 8;
const STEP = 8;
const REACHES = [4, 5, 6, 7];
const SIZES = [1, 2, 2, 3];
const MEMBER_REACH = [58, 84];
const CLUSTER_GAP = 92;
const AIR = 10;
const BOX_MARGIN = 3;
const SHELTER_MARGIN = 6;
const COLLINEAR = 1400;
const BAND_HEIGHT = 28;
const BAND_SPAN = 240;
const BAND_LIMITS = [2, 3, Infinity];
const ENCLOSURE_WEIGHT = 0.25;
const ROOM_STEP = 0.1;
const ROOM_MAX = 2.2;
const TRIES = 40;
const LANE_GAP = 28;
const FIGURE = { w: 32, h: 36 };
const COVER_LIMIT = 0.33;
const FILL_STEP = 2;
const FILL_REACHES = [7, 12, 16];
const FILL_BAND = 5;

function generator(seed) {
  let state = seed || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function bodyPoints(x, y, body) {
  const points = [];
  const cy = y + body.cy;
  for (let gx = -body.rx; gx <= body.rx; gx += SAMPLE) {
    for (let gy = -body.ry; gy <= body.ry; gy += SAMPLE) {
      if ((gx / body.rx) ** 2 + (gy / body.ry) ** 2 <= 1) points.push({ x: x + gx, y: cy + gy });
    }
  }
  points.push({ x, y });
  return points;
}

function boxPoints(x, y, body) {
  const points = [];
  const xs = [];
  const ys = [];
  for (let g = -body.rx; g <= body.rx; g += SAMPLE) xs.push(g);
  for (let g = -body.ry; g <= body.ry; g += SAMPLE) ys.push(g);
  xs.push(body.rx);
  ys.push(body.ry);
  for (const gx of xs) {
    for (const gy of ys) points.push({ x: x + gx, y: y + body.cy + gy });
  }
  return points;
}

function inBox(point, box, margin) {
  return (
    point.x >= box.x - margin &&
    point.x < box.x + box.w + margin &&
    point.y >= box.y - margin &&
    point.y < box.y + box.h + margin
  );
}

function openAt(mask, point) {
  const [col, row] = tileOf(mask, point);
  if (col < 0 || row < 0 || col >= mask.cols || row >= mask.rows) return false;
  return mask.cells[row * mask.cols + col] === 1;
}

function coveredShare(layout, point) {
  const { covered, tile } = layout;
  const left = point.x - FIGURE.w / 2;
  const top = point.y - FIGURE.h;
  let area = 0;
  for (let row = Math.floor(top / tile); row * tile < point.y; row++) {
    for (let col = Math.floor(left / tile); col * tile < left + FIGURE.w; col++) {
      if (covered[row]?.[col] !== "1") continue;
      const width = Math.min(left + FIGURE.w, (col + 1) * tile) - Math.max(left, col * tile);
      const height = Math.min(point.y, (row + 1) * tile) - Math.max(top, row * tile);
      area += width * height;
    }
  }
  return area / (FIGURE.w * FIGURE.h);
}

function reachFrom(mask, point) {
  const [col, row] = tileOf(mask, point);
  if (!openAt(mask, point)) return new Uint8Array(mask.cells.length);
  return flood(mask, row * mask.cols + col);
}

export function shelterBox(shelter, tile) {
  if (!shelter) return null;
  return {
    x: shelter.col * tile,
    y: shelter.row * tile,
    w: shelter.cols * tile,
    h: shelter.rows * tile,
  };
}

function kitBoxes(kit, origin) {
  return [...kit.bodies, ...kit.caps].map((piece) => ({
    x: origin.x + piece.x,
    y: origin.y + piece.y,
    w: piece.w,
    h: piece.h,
  }));
}

function floorTiles(kit, rect, tile) {
  const cells = [];
  kit.floor?.forEach((line, row) => {
    for (let col = 0; col < line.length; col++) {
      if (line[col] === "1") cells.push([rect.col + col, rect.row + row]);
    }
  });
  return { cells, set: new Set(cells.map(([c, r]) => `${c},${r}`)), tile };
}

function floorGap(floor, col, row) {
  let best = Infinity;
  for (const [c, r] of floor.cells)
    best = Math.min(best, Math.max(Math.abs(c - col), Math.abs(r - row)));
  return best;
}

function enclosure(mask, col, row) {
  let count = 0;
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const c = col + dc;
      const r = row + dr;
      const open =
        c >= 0 && r >= 0 && c < mask.cols && r < mask.rows && mask.cells[r * mask.cols + c] === 1;
      if (!open) count++;
    }
  }
  return Math.min(count, 8);
}

function banded(point, others, limit) {
  const near = others.filter(
    (other) => Math.abs(other.y - point.y) < BAND_HEIGHT && Math.abs(other.x - point.x) < BAND_SPAN
  );
  return near.length >= limit;
}

function cross(a, b, c) {
  return Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
}

function laneOf(layout, mask, shelter) {
  if (!shelter?.doored) return [];
  return doorPath(layout, mask, shelter) ?? [doorOf(shelter, layout.tile)];
}

export function seatOutside(scene) {
  const { layout, mask, kit, shelter, seed, loose } = scene;
  const tile = layout.tile;
  const [rectCol, rectRow, rectCols, rectRows] = layout.camp.rect;
  const rect = { col: rectCol, row: rectRow };
  const origin = { x: rectCol * tile, y: rectRow * tile };
  const inside = layout.camp.spots;
  const need = Math.max(0, (kit.seats ?? 18) - inside.length);
  const boxes = kitBoxes(kit, origin);
  const shelterArea = shelterBox(shelter, tile);
  const floor = floorTiles(kit, rect, tile);
  const standing = [
    ...layout.camp.pois.map((poi) => ({ x: poi.x, y: poi.y })),
    ...layout.camp.trainerSpots,
  ];
  const exit = layout.camp.exitSpot;
  const reachable = reachFrom(mask, exit);
  const walk = layout.camp.walk ?? [];
  const walkCols = walk[0]?.length ?? 0;
  const walkFlat = Uint8Array.from(walk.join(""), (cell) => (cell === "1" ? 1 : 0));
  const walkable = (point) => {
    const col = Math.floor((point.x - origin.x) / CELL);
    const row = Math.floor((point.y - origin.y) / CELL);
    return col >= 0 && col < walkCols && row >= 0 && walkFlat[row * walkCols + col] === 1;
  };
  const passage = { rx: RESIDENT.rx + WALKER.rx, ry: RESIDENT.ry + WALKER.ry, cy: RESIDENT.cy };
  const lane = laneOf(layout, mask, shelter);
  const rand = generator(seed);
  const fixed = [
    ...inside.map((spot) => ({ spot, body: RESIDENT, gap: AIR })),
    ...standing.map((spot) => ({ spot, body: TRAINER, gap: AIR / 2 })),
  ];

  const clearOf = (point, body, spots) =>
    spots.every((other) => apart(point, body, other, RESIDENT, AIR));

  const valid = (point, body, spots, reach, shun) => {
    if (shun && coveredShare(layout, point) > COVER_LIMIT) return false;
    const [col, row] = tileOf(mask, point);
    if (floor.set.has(`${col},${row}`) || floorGap(floor, col, row) > reach) return false;
    if (
      col < 0 ||
      row < 0 ||
      col >= mask.cols ||
      row >= mask.rows ||
      reachable[row * mask.cols + col] !== 1
    )
      return false;
    const points = bodyPoints(point.x, point.y, body);
    if (!points.every((p) => openAt(mask, { x: p.x, y: Math.max(p.y, point.y - tile) })))
      return false;
    if (points.some((p) => boxes.some((box) => inBox(p, box, BOX_MARGIN)))) return false;
    if (shelterArea && points.some((p) => inBox(p, shelterArea, SHELTER_MARGIN))) return false;
    if (bodyPoints(point.x, point.y, passage).some(walkable)) return false;
    if (!apart(point, body, exit, TRAINER, 0)) return false;
    if (!lane.every((step) => apart(point, body, step, WALKER, LANE_GAP))) return false;
    if (!fixed.every((item) => apart(point, body, item.spot, item.body, item.gap))) return false;
    return clearOf(point, body, spots);
  };

  const lattice = (reach, step) => {
    const points = [];
    for (
      let y = origin.y - reach * tile;
      y < origin.y + rectRows * tile + reach * tile;
      y += step
    ) {
      for (
        let x = origin.x - reach * tile;
        x < origin.x + rectCols * tile + reach * tile;
        x += step
      )
        points.push({ x, y });
    }
    return points;
  };

  const attempt = (reach, limit, shun) => {
    const spots = [];
    const centres = [];
    const pool = lattice(reach, STEP).filter((point) => valid(point, RESIDENT, [], reach, shun));
    const weigh = (point) => {
      const [col, row] = tileOf(mask, point);
      const near = floorGap(floor, col, row);
      return (
        (1 + enclosure(mask, col, row) * ENCLOSURE_WEIGHT) * Math.exp(-(((near - 1) / 1.6) ** 2))
      );
    };
    for (let guard = 0; spots.length < need && guard < 80; guard++) {
      const options = pool.filter(
        (point) =>
          clearOf(point, RESIDENT, spots) &&
          centres.every((c) => Math.hypot(point.x - c.x, point.y - c.y) >= CLUSTER_GAP)
      );
      if (options.length === 0) break;
      let centre = null;
      for (let tries = 0; tries < TRIES && centre === null; tries++) {
        const total = options.reduce((sum, point) => sum + weigh(point), 0);
        let roll = rand() * total;
        const found =
          options.find((point) => (roll -= weigh(point)) < 0) ?? options[options.length - 1];
        const lined =
          centres.length >= 2 &&
          cross(centres[centres.length - 2], centres[centres.length - 1], found) < COLLINEAR;
        if (!lined && !banded(found, [...inside, ...spots], limit)) centre = found;
      }
      centre = centre ?? options[0];
      centres.push(centre);
      const group = [centre];
      const size = SIZES[Math.floor(rand() * SIZES.length)];
      for (let member = 1; member < size; member++) {
        for (let tries = 0; tries < 24; tries++) {
          const angle = rand() * Math.PI * 2;
          const radius = MEMBER_REACH[0] + rand() * (MEMBER_REACH[1] - MEMBER_REACH[0]);
          const point = {
            x: Math.round((centre.x + Math.cos(angle) * radius) / 2) * 2,
            y: Math.round((centre.y + Math.sin(angle) * radius * 0.8) / 2) * 2,
          };
          if (
            !valid(point, RESIDENT, [...spots, ...group], reach, shun) ||
            banded(point, [...inside, ...spots, ...group], limit)
          )
            continue;
          group.push(point);
          break;
        }
      }
      for (const point of group) {
        if (spots.length < need) spots.push(point);
      }
    }
    return spots;
  };

  const search = (shun) => {
    let found = [];
    for (const limit of BAND_LIMITS) {
      for (const reach of REACHES) {
        found = attempt(reach, limit, shun);
        if (found.length >= need) break;
      }
      if (found.length >= need) break;
    }
    return found;
  };

  let best = search(Boolean(layout.covered));
  if (layout.covered && best.length < need) {
    const hidden = search(false);
    if (hidden.length > best.length) best = hidden;
  }
  const fill = (found, shun) => {
    const spots = [...found];
    for (const reach of FILL_REACHES) {
      for (const point of lattice(reach, FILL_STEP)) {
        if (spots.length >= need) return spots;
        if (
          valid(point, RESIDENT, spots, reach, shun) &&
          !banded(point, [...inside, ...spots], FILL_BAND)
        )
          spots.push(point);
      }
    }
    return spots;
  };
  if (loose) {
    if (layout.covered) best = fill(best, true);
    best = fill(best, false);
  }
  const roomOf = (point) => {
    let room = 1;
    for (
      let factor = 1;
      factor <= ROOM_MAX + 1e-9;
      factor = Math.round((factor + ROOM_STEP) * 100) / 100
    ) {
      const body = { rx: RESIDENT.rx * factor, ry: RESIDENT.ry * factor, cy: RESIDENT.cy * factor };
      const neighbours = best.filter((other) => other !== point);
      const fits =
        [...inside, ...neighbours].every((other) => apart(point, body, other, RESIDENT, 0)) &&
        standing.every((spot) => apart(point, body, spot, TRAINER, 0));
      if (
        !fits ||
        boxPoints(point.x, point.y, body).some(
          (p) =>
            boxes.some((box) => inBox(p, box, 0)) ||
            (shelterArea && inBox(p, shelterArea, 0)) ||
            !openAt(mask, { x: p.x, y: Math.max(p.y, point.y - tile) })
        )
      )
        break;
      room = factor;
    }
    return room;
  };
  return { spots: best, rooms: best.map(roomOf), short: Math.max(0, need - best.length) };
}
