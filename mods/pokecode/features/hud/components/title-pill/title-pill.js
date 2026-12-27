import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { ASSETS } from "../../../../shared/assets/assets.js";
import { SIZES } from "../../../../shared/theme/tokens.js";
import { shield } from "../../../../shared/ui/glass.js";
import { titlePillLayout } from "../../../../shared/utils/title-pill.js";
import { PILL } from "../../hud.model.js";
import { HUD_ID, dot, faces, label } from "../parts/parts.js";

const LOGOS = { dark: ASSETS.logoNight, light: ASSETS.logoCream };
const DIVIDER_HEIGHT = 14;

function titleRow(c, pill, iconOnly) {
  const working = pill.working > 0;
  const counted = pill.count !== "";
  const dotColor = working ? c.t.amber : c.t.red;
  const parts = faces(pill.mascots);
  if (!iconOnly)
    parts.push(
      label(c, pill.label, c.t.t1),
      div().w(PILL.divider).h(DIVIDER_HEIGHT).flex_none().bg(c.t.hairline)
    );
  if (counted) parts.push(dot(c, "working", dotColor, working));
  if (iconOnly && counted) parts.push(label(c, pill.count, c.t.t2));
  if (!iconOnly) parts.push(label(c, pill.status, pill.quiet ? c.t.t3 : c.t.t2));
  return parts;
}

export function titlePillContent(c, pill, iconOnly) {
  const { rect, logo, row2 } = titlePillLayout(SIZES, iconOnly ? pill.row2Compact : pill.row2Full);
  return div()
    .id(`${HUD_ID}-${pill.id}-hit`)
    .absolute()
    .inset_0()
    .on_mouse_down("left", shield)
    .child(
      image(LOGOS[c.state.mode] ?? LOGOS.dark)
        .absolute()
        .left(logo.left - rect.left)
        .top(logo.top - rect.top)
        .w(logo.width)
        .h(logo.height)
    )
    .child(
      h_flex()
        .absolute()
        .left(row2.left - rect.left)
        .top(row2.top - rect.top)
        .w(row2.width)
        .h(row2.height)
        .items_center()
        .gap(PILL.iconGap)
        .children(titleRow(c, pill, iconOnly))
    );
}
