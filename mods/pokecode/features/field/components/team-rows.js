import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spritePath } from "../../../shared/assets/assets.js";
import { harnessOf, teamOf } from "../../../shared/lib/harness/harness.js";
import { TEAM_IDS } from "../../../shared/lib/roster/teams.js";
import { TEAM } from "../../../shared/theme/tokens.js";
import { fillOf, isGame } from "../../../shared/ui/style-kit.js";
import { teamColour } from "./scene/utils/team-accent.js";

const DOT = 8;
const ICON = 24;

function teamTab(t, { id, shown, paint, onClick, onHover }) {
  const harness = harnessOf(id);
  const active = id === shown;
  const surface = isGame(paint?.style) ? fillOf(paint, "glassChat") : t.popover;
  const colour = teamColour(id, surface) ?? TEAM[teamOf(harness).id][paint?.mode ?? "dark"];
  return h_flex()
    .id(`picker-team-${id}`)
    .accessibility_label(`${harness.name} team${active ? ", selected" : ""}`)
    .flex_1()
    .h(28)
    .gap(6)
    .items_center()
    .justify_center()
    .rounded(6)
    .border(1)
    .border_color(active ? colour : t.border)
    .text_size(12)
    .text_color(active ? t.foreground : t.muted)
    .when(active, (el) => el.bg(t.selected))
    .on_hover(onHover)
    .hover((el) => el.bg(active ? t.selected : t.hover))
    .on_click(onClick)
    .child(div().flex_none().w(DOT).h(DOT).rounded(DOT).bg(colour))
    .child(harness.name);
}

export function teamSwitch(t, { shown, paint, onPick, hoverOf }) {
  return h_flex()
    .flex_none()
    .gap(6)
    .children(
      TEAM_IDS.map((id) =>
        teamTab(t, {
          id,
          shown,
          paint,
          onClick: (_event, cx) => onPick(id, cx),
          onHover: hoverOf(`team-${id}`),
        })
      )
    );
}

export function drawRow(t, action) {
  return h_flex()
    .h(28)
    .flex_none()
    .gap(8)
    .items_center()
    .child(image(spritePath("icons", "random.png")).flex_none().w(ICON).h(ICON))
    .child(
      div()
        .flex_1()
        .truncate()
        .text_size(12)
        .text_color(t.foreground)
        .child("New species for every role")
    )
    .child(action);
}
