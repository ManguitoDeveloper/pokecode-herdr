import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { cursor, disclosure, typed } from "./chrome.js";
import iconMap from "./iconmap.js";
import { iconPath, pickIcon } from "./iconpick.js";
import { branchLabel, statusLetter, statusToken, syncLabel } from "./scmmodel.js";
import { iconImage } from "./scmui.js";

const ROW_HEIGHT = 28;
const SMALL_ROW = 24;
const REPO_ROW = 30;
const NOTE_ROW = 26;
export const ROW_GAP = 1;
const INDENT = 12;

const HEIGHT_BY_KIND = { file: ROW_HEIGHT, repo: REPO_ROW, section: SMALL_ROW, folder: SMALL_ROW };

export function rowHeight(row) {
  return (HEIGHT_BY_KIND[row.kind] ?? NOTE_ROW) + ROW_GAP;
}

function disclosureState(row) {
  if (row.kind === "repo" && !row.collapsible) return "none";
  if (row.expanded) return "open";
  return "closed";
}

function chevron(view, t, row) {
  return disclosure(t, view.host.config.pokecodeDir, disclosureState(row));
}

function cursorSlot(view, t, selected) {
  const glyphDir = view.host.config.pokecodeDir;
  const animated = !view.host.look.reduceMotion();
  return div()
    .w(11)
    .flex_none()
    .when(selected, (el) => el.child(cursor(t, glyphDir, animated)));
}

function shell(view, t, row, selected) {
  return h_flex()
    .id(`scm-row-${row.key}`)
    .w_full()
    .h(HEIGHT_BY_KIND[row.kind])
    .flex_none()
    .pl(4 + row.depth * INDENT)
    .pr(6)
    .gap(5)
    .items_center()
    .rounded(6)
    .cursor_pointer()
    .when(selected, (el) => el.bg(t.selected).border(1).border_color(t.selectedRing))
    .when(!selected, (el) => el.hover((s) => s.bg(t.hover)));
}

function repoRow(view, t, f, row, selected, focused) {
  const { repo } = row;
  const sync = syncLabel(repo);
  const icon = view.speciesIcon(repo);
  return shell(view, t, row, selected)
    .child(cursorSlot(view, t, focused))
    .child(chevron(view, t, row))
    .when(icon !== undefined, (el) => el.child(iconImage(icon, 16)))
    .child(typed(div(), f.body, 13, t.t1).font_weight(600).truncate().min_w(0).child(repo.name))
    .child(
      typed(div(), f.mono, 11, t.t2)
        .flex_none()
        .max_w(110)
        .truncate()
        .px(5)
        .rounded(4)
        .bg(t.raise)
        .child(branchLabel(repo))
    )
    .when(sync !== "", (el) => el.child(typed(div(), f.mono, 11, t.t3).flex_none().child(sync)))
    .child(div().flex_1())
    .when(repo.readOnly, (el) =>
      el.child(
        typed(div(), f.mono, 10, t.amber)
          .flex_none()
          .px(4)
          .rounded(4)
          .border(1)
          .border_color(t.hairline)
          .child("read-only")
      )
    )
    .child(typed(div(), f.mono, 11, t.t3).flex_none().child(String(row.count)));
}

function sectionRow(view, t, f, row, selected, focused) {
  return shell(view, t, row, selected)
    .child(cursorSlot(view, t, focused))
    .child(chevron(view, t, row))
    .child(typed(div(), f.small, 9, t.t2).child(row.label))
    .child(typed(div(), f.mono, 11, t.t3).child(String(row.count)))
    .child(div().flex_1());
}

function folderRow(view, t, f, row, selected, focused) {
  const icon = iconPath(pickIcon(row.path, "folder", row.expanded, iconMap), iconMap);
  return shell(view, t, row, selected)
    .child(cursorSlot(view, t, focused))
    .child(chevron(view, t, row))
    .when(icon !== null, (el) => el.child(iconImage(icon, 14)))
    .child(typed(div(), f.body, 12.5, t.t1).truncate().min_w(0).child(row.name))
    .child(div().flex_1())
    .child(typed(div(), f.mono, 11, t.t3).flex_none().child(String(row.count)));
}

function fileRow(view, t, f, row, selected, focused) {
  const { file } = row;
  const icon = iconPath(pickIcon(file.path, "file", false, iconMap), iconMap);
  const stat = file.add === null ? null : `+${file.add} −${file.del}`;
  return shell(view, t, row, selected)
    .child(cursorSlot(view, t, focused))
    .child(div().w(12).flex_none())
    .when(icon !== null, (el) => el.child(iconImage(icon, 14)))
    .child(typed(div(), f.body, 12.5, t.t1).flex_none().max_w_full().truncate().child(row.name))
    .when(view.mode === "list" && row.dir !== "", (el) =>
      el.child(typed(div(), f.body, 11.5, t.t3).min_w(0).truncate().child(row.dir))
    )
    .child(div().flex_1())
    .when(stat !== null, (el) => el.child(typed(div(), f.mono, 10.5, t.t3).flex_none().child(stat)))
    .child(
      typed(div(), f.mono, 11.5, t[statusToken(file)]).w(12).flex_none().child(statusLetter(file))
    );
}

function noteRow(t, f, row) {
  let color = t.t3;
  if (row.kind === "error") color = t.red;
  return typed(div(), f.body, 12, color)
    .id(`scm-note-${row.key}`)
    .w_full()
    .flex_none()
    .py(3)
    .pl(24 + row.depth * INDENT)
    .pr(8)
    .child(row.text);
}

const BUILDERS = { repo: repoRow, section: sectionRow, folder: folderRow, file: fileRow };

export function renderRow(view, t, f, row, marks) {
  const build = BUILDERS[row.kind];
  if (build === undefined) return noteRow(t, f, row);
  const focused = row.key === marks.focus;
  return build(view, t, f, row, focused || marks.keys.has(row.key), focused);
}
