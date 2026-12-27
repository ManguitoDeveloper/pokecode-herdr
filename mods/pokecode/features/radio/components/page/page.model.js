import { MESSAGES } from "../../utils/copy.js";
import {
  UNSORTED,
  categoryRows,
  generationLabel,
  generationRows,
  indexFor,
} from "../../radio.model.js";

const KEY_MIN = 190;
const COLUMNS = Object.freeze({ min: 2, max: 5, fallback: 3 });
const GENERATION_KEY = 96;
const GENERATION_GAP = 8;
const DEFAULT_WIDTH = 560;
const PAGE_INSET = 56;

export function clockText(seconds) {
  const whole = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export function elapsedRatio(status) {
  if (!status || !(status.duration > 0)) return 0;
  return Math.min(1, Math.max(0, status.position / status.duration));
}

export function pillText(view) {
  if (!view?.song) return null;
  return {
    title: view.song.display,
    label: view.label,
    paused: view.state !== "playing",
    next: view.next?.display ?? null,
  };
}

function categoryText(map, song) {
  if (song.category === UNSORTED) return "Unsorted";
  return indexFor(map).categories.get(song.category)?.label ?? "";
}

export function metaLine(view, map) {
  const { song, album } = view;
  return [generationLabel(song.generation), album?.label ?? "", categoryText(map, song)]
    .filter((part) => part !== "")
    .join(" · ");
}

export function cardKey(state, view) {
  if (state.denied === true) return "denied";
  if (view.library.state === "ready") return null;
  return view.library.state;
}

export function bannerKeys(view) {
  return [view.message, view.notice].filter((key) => key !== null && key !== undefined);
}

export function footerParts(library) {
  const unsorted = library.songs.filter((song) => song.category === UNSORTED).length;
  return { songs: library.songs.length, unsorted };
}

export const countText = (row) =>
  row.matching === row.total ? String(row.total) : `${row.matching}/${row.total}`;

const rowTicked = (row) => row.state !== "empty" || row.kids.some((kid) => kid.state !== "empty");
export const groupTicks = (group) => group.rows.filter(rowTicked).length;

export function filterGroups(state) {
  const { radio, map } = state;
  const generation = generationRows(radio.library, radio.filter, map).map((row) => ({
    ...row,
    kind: "generation",
    kids: row.albums.map((album) => ({ ...album, kind: "album" })),
  }));
  const category = categoryRows(radio.library, radio.filter, map).map((row) => ({
    ...row,
    kind: "category",
    kids: row.subs.map((sub) => ({ ...sub, kind: "category" })),
  }));
  return [
    { id: "generation", label: MESSAGES.generation, clear: "generation", rows: generation },
    { id: "category", label: MESSAGES.category, clear: "category", rows: category },
  ];
}

export function isOpen(state, id, fallback = false) {
  return state.ui?.open?.[id] ?? fallback;
}

export function rowOpen(state, group, row) {
  return isOpen(state, `${group.id}:${row.key}`, rowTicked(row));
}

export function chunk(list, size) {
  const rows = [];
  for (let at = 0; at < list.length; at += size) rows.push(list.slice(at, at + size));
  return rows;
}

const roomOf = (width) =>
  Math.max(0, (Number.isFinite(width) ? width : DEFAULT_WIDTH) - PAGE_INSET);

export function categoryColumns(width) {
  if (!Number.isFinite(width)) return COLUMNS.fallback;
  return Math.min(COLUMNS.max, Math.max(COLUMNS.min, Math.floor(roomOf(width) / KEY_MIN)));
}

export function generationColumns(width) {
  return Math.max(
    3,
    Math.floor((roomOf(width) + GENERATION_GAP) / (GENERATION_KEY + GENERATION_GAP))
  );
}
