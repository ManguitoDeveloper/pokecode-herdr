import { div, image } from "gpui-kit";
import { ASSETS } from "../../../../shared/assets/assets.js";
import { mascotMark } from "../../../../shared/ui/mascot/mascot.js";
import { MOTION, TYPE } from "../../../../shared/theme/tokens.js";
import { PILL } from "../../hud.model.js";
import { pulsing } from "../../../../shared/ui/pulse.js";

export const HUD_ID = "pokecode-hud";

const KRABBY_SIZE = { width: 18, height: 15 };

const withFont = (el, family) => {
  if (family === null || family === undefined) return el;
  return el.font_family(family);
};

export const label = (c, value, color) =>
  withFont(
    div().text_size(TYPE.pixel.hud).text_color(color).whitespace_nowrap().child(value),
    c.pixel
  );

export const monoLabel = (c, value, color) =>
  withFont(
    div().text_size(TYPE.mono.chip).text_color(color).whitespace_nowrap().child(value),
    c.mono
  );

const krabby = () => image(ASSETS.krabby18).w(KRABBY_SIZE.width).h(KRABBY_SIZE.height).flex_none();

const still = ({ mascot, status }) =>
  div()
    .relative()
    .w(KRABBY_SIZE.width)
    .h(KRABBY_SIZE.height)
    .flex_none()
    .child(mascotMark(mascot, status, 1, true));

export const faces = (mascots) => (mascots === undefined ? [krabby()] : mascots.map(still));

export function dot(c, id, color, pulse) {
  const [from, to] = MOTION.pulseRange;
  return div()
    .id(`${HUD_ID}-${id}`)
    .w(PILL.dot)
    .h(PILL.dot)
    .rounded(PILL.dot / 2)
    .bg(color)
    .flex_none()
    .when(pulse, (el) =>
      pulsing(el, { from, to, period: MOTION.pulseMs }, { reduced: c.state.reduceMotion })
    );
}
