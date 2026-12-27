import { CELL, RESIDENT, STEPS, WALKER, apart, flood } from "./bodies.js";

const DOOR_GAP = 14;
const UP = 4;
const FEET = 14;
const DOOR_STEPS = 36;
const SEAT_GAP = 2;
const SHIFTS = [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5, -6, 6];
const ORDERS = [
  ["above", "left", "right"],
  ["left", "above", "right"],
  ["right", "above", "left"],
];
const LAST_RESORT = ["below"];
const PASSES = [
  { sides: (order) => order, doored: true },
  { sides: (order) => order, doored: false },
  { sides: () => LAST_RESORT, doored: true },
  { sides: () => LAST_RESORT, doored: false },
];
const ANCHORS = {
  left: (rect, art) => ({
    col: rect.col - art.cols,
    row: rect.row + rect.h - art.rows,
    axis: "row",
  }),
  right: (rect, art) => ({
    col: rect.col + rect.w,
    row: rect.row + rect.h - art.rows,
    axis: "row",
  }),
  above: (rect, art) => ({
    col: rect.col + Math.floor((rect.w - art.cols) / 2),
    row: rect.row - art.rows,
    axis: "col",
  }),
  below: (rect, art) => ({
    col: rect.col + Math.floor((rect.w - art.cols) / 2),
    row: rect.row + rect.h,
    axis: "col",
  }),
};

function rectOf(layout) {
  const [col, row, w, h] = layout.camp.rect;
  return { col, row, w, h };
}

export function footprint(spot) {
  return { col: spot.col, row: spot.row + spot.rows - spot.foot, w: spot.cols, h: spot.foot };
}

export function doorOf(spot, tile) {
  return {
    name: "door",
    x: spot.col * tile + spot.door,
    y: (spot.row + spot.rows) * tile + DOOR_GAP,
    row: UP,
  };
}

function doorCell(spot, tile) {
  const door = doorOf(spot, tile);
  return [Math.floor(door.x / tile), Math.floor(door.y / tile)];
}

export function frontOf(spot, tile) {
  return (spot.row + spot.rows) * tile;
}

function cellsOf(box) {
  const cells = [];
  for (let row = box.row; row < box.row + box.h; row++) {
    for (let col = box.col; col < box.col + box.w; col++) cells.push([col, row]);
  }
  return cells;
}

function groundOf(spot) {
  const rows = Math.min(spot.rows, spot.foot + 1);
  return cellsOf({ col: spot.col, row: spot.row + spot.rows - rows, w: spot.cols, h: rows });
}

export function blockShelter(mask, spot) {
  for (const [col, row] of cellsOf(footprint(spot))) mask.cells[row * mask.cols + col] = 0;
}

function exitIndex(layout, mask) {
  const [col, row] = layout.camp.exit;
  return row * mask.cols + col;
}

function reachFrom(layout, mask) {
  const seen = flood(mask, exitIndex(layout, mask));
  return { seen, size: seen.reduce((sum, cell) => sum + cell, 0) };
}

function walkOpen(layout, mask, spot, x, y) {
  const [col, row, cols, rows] = layout.camp.rect;
  const tile = layout.tile;
  const sheltered =
    x >= spot.col * tile - FEET &&
    x < (spot.col + spot.cols) * tile + FEET &&
    y >= spot.row * tile &&
    y < (spot.row + spot.rows) * tile + CELL;
  if (sheltered) return false;
  if (x >= col * tile && y >= row * tile && x < (col + cols) * tile && y < (row + rows) * tile) {
    return (
      layout.camp.walk[Math.floor((y - row * tile) / CELL)]?.[
        Math.floor((x - col * tile) / CELL)
      ] === "1"
    );
  }
  const free = (px) => isOpen(mask, Math.floor(px / tile), Math.floor(y / tile));
  return free(x) && free(x - FEET) && free(x + FEET);
}

function seatsClear(layout, point) {
  return layout.camp.spots.every((seat) => apart(point, WALKER, seat, RESIDENT, SEAT_GAP));
}

export function doorPath(layout, mask, spot) {
  const door = doorOf(spot, layout.tile);
  const stands = new Set(
    layout.camp.pois
      .filter((poi) => poi.name !== "door")
      .flatMap((poi) =>
        STEPS.concat([[0, 0]]).map(
          ([di, dj]) => `${Math.floor(poi.x / CELL) + di},${Math.floor(poi.y / CELL) + dj}`
        )
      )
  );
  const start = [Math.floor(door.x / CELL), Math.floor(door.y / CELL)];
  const from = new Map([[start.join(","), null]]);
  let frontier = [start];
  for (let step = 0; step <= DOOR_STEPS && frontier.length > 0; step++) {
    const hit = frontier.find(([i, j]) => stands.has(`${i},${j}`));
    if (hit) {
      const path = [];
      for (let key = hit.join(","); key !== null; key = from.get(key)) {
        const [i, j] = key.split(",").map(Number);
        path.push({ x: i * CELL + CELL / 2, y: j * CELL + CELL / 2 });
      }
      return path.reverse();
    }
    const next = [];
    for (const [i, j] of frontier) {
      for (const [di, dj] of STEPS) {
        const key = `${i + di},${j + dj}`;
        const point = { x: (i + di) * CELL + CELL / 2, y: (j + dj) * CELL + CELL / 2 };
        const open =
          walkOpen(layout, mask, spot, point.x, point.y) &&
          (stands.has(key) || seatsClear(layout, point));
        if (!from.has(key) && open) {
          from.set(key, `${i},${j}`);
          next.push([i + di, j + dj]);
        }
      }
    }
    frontier = next;
  }
  return null;
}

function holds(layout, mask, spot, before, doored) {
  const copy = { ...mask, cells: mask.cells.slice() };
  blockShelter(copy, spot);
  const lost = cellsOf(footprint(spot)).filter(
    ([col, row]) => before.seen[row * mask.cols + col] === 1
  ).length;
  if (doored && doorPath(layout, copy, spot) === null) return false;
  return reachFrom(layout, copy).size === before.size - lost;
}

function isOpen(mask, col, row) {
  return (
    col >= 0 &&
    row >= 0 &&
    col < mask.cols &&
    row < mask.rows &&
    mask.cells[row * mask.cols + col] === 1
  );
}

function doorOpen(mask, spot, tile) {
  const [col, row] = doorCell(spot, tile);
  return isOpen(mask, col, row);
}

function fits(mask, spot, taken, tile, doored) {
  const inside =
    spot.col >= 0 &&
    spot.row >= 0 &&
    spot.col + spot.cols <= mask.cols &&
    spot.row + spot.rows <= mask.rows;
  if (!inside) return false;
  if (doored && !doorOpen(mask, spot, tile)) return false;
  return groundOf(spot).every(
    ([col, row]) => mask.cells[row * mask.cols + col] === 1 && !taken.has(`${col},${row}`)
  );
}

function candidates(layout, variant, side) {
  const { axis, ...anchor } = ANCHORS[side](rectOf(layout), variant);
  return SHIFTS.map((shift) => ({ ...anchor, [axis]: anchor[axis] + shift }));
}

export function* shelterSpots(layout, mask, index, chain) {
  if (!layout.camp || !chain || chain.length === 0) return;
  const taken = new Set(
    [...layout.camp.slots, ...layout.camp.trainers, layout.camp.exit].map(
      ([col, row]) => `${col},${row}`
    )
  );
  const before = reachFrom(layout, mask);
  const order = ORDERS[Math.abs(index) % ORDERS.length];
  for (const pass of PASSES) {
    for (const [rank, variant] of chain.entries()) {
      for (const side of pass.sides(order)) {
        for (const spot of candidates(layout, variant, side)) {
          const whole = { ...variant, ...spot };
          if (
            fits(mask, whole, taken, layout.tile, pass.doored) &&
            holds(layout, mask, whole, before, pass.doored)
          )
            yield { ...whole, side, rank, doored: pass.doored };
        }
      }
    }
  }
}
