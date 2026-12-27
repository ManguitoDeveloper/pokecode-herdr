import { div } from "gpui-kit";
import { stageTree } from "../../../../features/field/components/scene/scene.js";
import { retimed } from "../../../../features/field/utils/motion.js";
import { reachesRect } from "../dock.model.js";

export function backdropEl(stage, colors, at, view, glides = new Map()) {
  const base = div().absolute().inset_0().bg(colors.canvas);
  if (stage === null) return base;
  const paint = { ...stage.paint, t: colors, scope: at.scope };
  const live = new Set();
  const retime = (scope) => (item) => {
    const key = `${scope}:${item.key}`;
    live.add(key);
    return retimed(item, glides, at.now, key);
  };
  const visible = {
    ...stage,
    actors: stage.actors
      .filter((item) => reachesRect(item.reach, stage, view))
      .map(retime("actor")),
    labels: stage.labels
      .filter((label) => reachesRect(label.reach, stage, view))
      .map(retime("label")),
  };
  for (const key of glides.keys()) if (!live.has(key)) glides.delete(key);
  return base.child(
    div()
      .id(`${at.scope}-world`)
      .absolute()
      .left(stage.x - at.left)
      .top(stage.y - at.top)
      .w(stage.width)
      .h(stage.height)
      .when(stage.policy !== null, (el) =>
        el.transition("left", stage.policy).transition("top", stage.policy)
      )
      .children(stageTree(paint, visible))
  );
}
