/** @import { PAPERS } from "./paper.data.js" */

/** @typedef {typeof PAPERS[number]} PaperRecord */

/** @typedef {{ width: number, height: number }} PaperSize */

/**
 * @typedef {{
 *   key: string,
 *   kind: string,
 *   text?: string,
 *   level?: number,
 *   line?: number,
 *   state?: { status?: string, w?: number, h?: number, width?: number, height?: number, path?: string },
 *   [field: string]: unknown,
 * }} PaperRow
 */

/**
 * @typedef {{
 *   codeHeight: (row: PaperRow) => number,
 *   fitImage: (size: PaperSize, room: number) => PaperSize,
 * }} PaperEnv
 */

/**
 * @typedef {{
 *   mk: string,
 *   text: string,
 *   width: number,
 *   size: number,
 *   pitch: number,
 *   font: string,
 *   plain: boolean,
 *   ink: string,
 * }} PaperMeasureItem
 */

/** @typedef {{ notify: () => void }} PaperContext */

/**
 * @typedef {{
 *   look: { paper: () => string, fonts: () => { pixel: string | null, small: string | null } },
 *   cx: { timer: { after: (ms: number, run: (cx: PaperContext) => void) => { cancel: () => void } } },
 *   codes: Map<number, object>,
 *   host: { reduceMotion: () => boolean },
 *   resize: (size: PaperSize, cx: PaperContext) => void,
 * }} PaperPanel
 */

export {};
