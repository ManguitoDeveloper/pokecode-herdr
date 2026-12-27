import { pickerWindow } from "../../sidebar/utils/default-space.js";
import { gridView } from "../components/frame-grid/frame-grid.js";
import {
  KINDS,
  choiceNote,
  choicesOf,
  groupTitle,
  kindOf,
} from "../../../shared/theme/frame-kinds.js";

export const FRAME_VIEW = "frames";
const KIND_VIEW_PREFIX = "frames:";
const BUSY_NOTE = "busy";
const CURRENT_NOTE = "current";

export function kindView(kindId) {
  return `${KIND_VIEW_PREFIX}${kindId}`;
}

export function kindOfView(view) {
  if (typeof view !== "string" || !view.startsWith(KIND_VIEW_PREFIX)) return null;
  return kindOf(view.slice(KIND_VIEW_PREFIX.length));
}

function rowOf(fields) {
  return { bare: true, icon: null, glyph: null, ...fields };
}

export function kindEntries(frames) {
  return KINDS.map((kind) =>
    rowOf({
      key: kind.id,
      label: kind.label,
      note: choiceNote(kind.id, frames[kind.id]),
      preview: { kind: kind.id, id: frames[kind.id] },
      group: FRAME_VIEW,
    })
  );
}

function noteOf(choice, current) {
  if (choice.id === current) return CURRENT_NOTE;
  if (choice.busy) return BUSY_NOTE;
  return "";
}

export function choiceEntries(kindId, current) {
  return choicesOf(kindId).map((choice) =>
    rowOf({
      key: choice.id,
      label: choice.label,
      note: noteOf(choice, current),
      current: choice.id === current,
      preview: { kind: kindId, id: choice.id },
      group: kindView(kindId),
      section: choice.group,
      sectionTitle: groupTitle(choice.group),
    })
  );
}

export function kindIndex(kindId) {
  return Math.max(
    0,
    KINDS.findIndex((kind) => kind.id === kindId)
  );
}

export function kindWindow(frames, index, start) {
  return pickerWindow(kindEntries(frames), index, start);
}

export function draftOf(menu) {
  if (!menu.open) return null;
  const kind = kindOfView(menu.view);
  if (kind === null) return null;
  const choice = choicesOf(kind.id)[menu.index];
  if (choice === undefined) return null;
  return { kind: kind.id, id: choice.id };
}

export function framedLook(look, draft) {
  if (draft === null || look.frames[draft.kind] === draft.id) return look;
  const frames = { ...look.frames, [draft.kind]: draft.id };
  return { ...look, frames, frame: frames.ui };
}

export function choiceGrid(kindId, current, spec) {
  const entries = choiceEntries(kindId, current);
  return { entries, offset: 0, total: entries.length, grid: gridView(entries, spec) };
}
