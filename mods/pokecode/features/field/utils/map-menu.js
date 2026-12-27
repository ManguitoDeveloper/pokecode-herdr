import { fieldPath } from "../../../shared/assets/assets.js";
import { layoutOf } from "../field.js";
import { RANDOM } from "./map-choice.js";

export const THUMB = { width: 96, height: 56 };
const GENERATED = "Generated";
const SECTION_ORDER = ["Generated", "Iberia", "Unova"];
const SECTION_KEY = "section:";
const SOURCE_NOTES = { generated: GENERATED, iberia: "Iberia", b2w2: "Unova" };

export function titleCase(text) {
  const spaced = String(text).replace(/[-_]+/g, " ").trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function nameOf(entry, index) {
  if (typeof entry.name === "string" && entry.name !== "") return entry.name;
  if (typeof entry.theme === "string" && entry.theme !== "") return titleCase(entry.theme);
  return `Map ${index + 1}`;
}

export function groupOf(entry) {
  if (typeof entry.source !== "string" || entry.source === "") return GENERATED;
  return SOURCE_NOTES[entry.source] ?? titleCase(entry.source);
}

export function mapThumb(entry, layout) {
  const scale = Math.min(THUMB.width / layout.cols, THUMB.height / layout.rows);
  const width = Math.round(layout.cols * scale);
  const height = Math.round(layout.rows * scale);
  const file = entry.thumb ?? entry.half ?? entry.file;
  return {
    file: fieldPath(file),
    width,
    height,
    left: Math.round((THUMB.width - width) / 2),
    top: Math.round((THUMB.height - height) / 2),
  };
}

export function mapRows(maps) {
  return maps.maps.map((entry, index) => ({
    key: entry.file,
    index,
    name: nameOf(entry, index),
    group: groupOf(entry),
    thumb: mapThumb(entry, layoutOf(maps, index)),
  }));
}

export function choiceName(rows, key) {
  return rows.find((row) => row.key === key)?.name ?? titleCase(RANDOM);
}

function sectionRank(label, order) {
  if (label === null) return -1;
  const at = order.indexOf(label);
  return at === -1 ? order.length : at;
}

export function sectionItems(rows, order = SECTION_ORDER) {
  const labels = [...new Set(rows.map((row) => row.group ?? null))].sort(
    (a, b) => sectionRank(a, order) - sectionRank(b, order)
  );
  return labels.flatMap((label) => {
    const members = rows
      .filter((row) => (row.group ?? null) === label)
      .map((row) => ({ ...row, kind: "row" }));
    if (label === null) return members;
    return [
      { kind: "section", key: `${SECTION_KEY}${label}`, label, count: members.length },
      ...members,
    ];
  });
}
