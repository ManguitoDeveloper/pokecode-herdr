/** @import { Chat } from "../chat.js" */
import { v_flex } from "gpui-base";
import { SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { textOf } from "../../../shared/ui/text.js";
import { COPY, SUGGESTION_WIDTH } from "../chat.constants.js";
import { askOf } from "../controllers/asks.js";
import { mascotImage } from "../../../shared/ui/mascot/mascot.js";
import { canType, harnessIn } from "../utils/harness.js";
import { openLayoutLabel } from "../../../shared/store/terminal-layout.js";
import { stateCard } from "./state-card.js";

/** @param {Chat} chat */
export function agentBody(chat, paint) {
  if (chat.agentView !== null) return v_flex().flex_1().min_h_0().child(chat.agentView);
  return stateCard(paint, { title: COPY.noAgent.title, text: COPY.noAgent.text });
}

function suggestions(paint, handlers) {
  const { t, fonts } = paint;
  return v_flex()
    .gap(6)
    .items_center()
    .children(
      COPY.empty.suggestions.map((text, index) =>
        textOf(fonts, "body", TYPE.body.name, t.t1, text)
          .id(`chat-suggestion-${index}`)
          .w(SUGGESTION_WIDTH)
          .px(12)
          .py(8)
          .rounded(SIZES.radius.row)
          .bg(t.raise)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_click((_event, cx) => handlers.suggest?.(text, cx))
      )
    );
}

/** @param {Chat} chat */
export function shellBody(chat, paint, view, handlers) {
  if (chat.shellView !== null) return chat.shellView;
  return terminalCard(paint, view, handlers);
}

export function terminalCard(paint, view, handlers) {
  const { chip } = view;
  const actions = [
    {
      id: "chat-open-main",
      label: openLayoutLabel(),
      primary: true,
      press: (cx) => handlers.openMain?.(chip, cx),
    },
  ];
  return stateCard(paint, {
    art: mascotImage(chip.mascot, "large"),
    title: COPY.terminal.title,
    text: chip.title,
    actions,
  });
}

/** @param {Chat} chat */
export function emptyBody(chat, view, paint) {
  const { handlers = {} } = chat.props;
  if (view.terminal !== null)
    return stateCard(paint, {
      art: mascotImage(view.chip?.mascot, "large"),
      title: COPY.quiet.title,
      text: canType(harnessIn(view)) ? COPY.quiet.text : null,
    });
  if (askOf(chat, view) !== null || view.meta?.state === "blocked")
    return stateCard(paint, {
      art: mascotImage(view.chip?.mascot, "large"),
      title: COPY.empty.title,
    });
  return stateCard(paint, {
    art: mascotImage(view.chip?.mascot, "large"),
    title: COPY.empty.title,
  }).child(suggestions(paint, handlers));
}
