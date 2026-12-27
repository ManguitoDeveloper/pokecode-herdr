import { windowActive } from "../lib/io/front.js";

/** @typedef {{ reduced?: boolean }} Motion */

let moves = false;

/** @param {Motion} how */
function moving({ reduced = false }) {
  if (reduced) return false;
  moves = true;
  return windowActive();
}

/**
 * @param {any} el
 * @param {{ from: number, to: number, period: number }} spec
 * @param {Motion} [how]
 */
export function pulsing(el, spec, how = {}) {
  if (!moving(how)) return el;
  return el.loop("opacity", spec);
}

/**
 * @param {any} el
 * @param {string} property
 * @param {{ from: number, to: number, period: number }} spec
 * @param {Motion} [how]
 */
export function drift(el, property, spec, how = {}) {
  if (!moving(how)) return el;
  return el.loop(property, spec);
}

/**
 * @param {any} el
 * @param {number} ms
 * @param {Motion} [how]
 */
export function spinning(el, ms, how = {}) {
  if (!moving(how)) return el;
  return el.spin(ms);
}

/**
 * @param {any} el
 * @param {string[]} list
 * @param {number} ms
 * @param {Motion} [how]
 */
export function framing(el, list, ms, how = {}) {
  if (!moving(how)) return el;
  return el.frames(list, ms);
}

/**
 * @template T
 * @param {Map<string, boolean> | undefined} drawn
 * @param {string} key
 * @param {() => T} draw
 * @returns {T}
 */
export function recordMotion(drawn, key, draw) {
  const outer = moves;
  moves = false;
  try {
    const tree = draw();
    drawn?.delete(key);
    if (moves) drawn?.set(key, windowActive());
    return tree;
  } finally {
    moves = outer || moves;
  }
}
