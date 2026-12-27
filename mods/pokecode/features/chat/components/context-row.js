import { div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { DEFAULT_ID } from "../../../shared/lib/harness/harness.js";
import { inFont } from "../../../shared/ui/bands.js";
import { SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { textOf } from "../../../shared/ui/text.js";
import {
  CHAT_PAGES,
  CONTEXT_PAD,
  COPY,
  ICONS,
  LINK_ICON,
  PAGE_ICONS,
  PAGE_LABELS,
  TILE,
} from "../chat.constants.js";
import { harnessIn } from "../utils/harness.js";
import { iconButton } from "./buttons.js";

function projectTile(paint, project) {
  return inFont(div(), paint.fonts.body)
    .flex_none()
    .w(TILE)
    .h(TILE)
    .flex()
    .items_center()
    .justify_center()
    .rounded(SIZES.radius.chip + 1)
    .bg(paint.t.mint)
    .text_size(TYPE.body.meta - 0.5)
    .font_semibold()
    .text_color(paint.t.onAccent)
    .child(project.slice(0, 1).toUpperCase());
}

function crumbLeft(paint, crumb) {
  const { t, fonts } = paint;
  const { project = "", branch = null } = crumb ?? {};
  return h_flex()
    .flex_1()
    .min_w_0()
    .items_center()
    .gap(8)
    .when(project !== "", (el) =>
      el
        .child(projectTile(paint, project))
        .child(
          textOf(fonts, "body", TYPE.body.name, t.t1, project)
            .font_medium()
            .truncate()
            .flex_none()
            .max_w(160)
        )
    )
    .when(branch !== null, (el) =>
      el.child(textOf(fonts, "body", TYPE.body.name, t.t3, "/").flex_none()).child(
        h_flex()
          .flex_1()
          .min_w_0()
          .items_center()
          .gap(4)
          .child(svg(ICONS.branch).flex_none().w(12).h(12).text_color(t.t2))
          .child(textOf(fonts, "mono", TYPE.mono.line, t.t2, branch).flex_1().min_w_0().truncate())
      )
    );
}

function terminalAction(view, handlers, dockable) {
  const { chip, terminal, shell } = view;
  if (handlers.back !== undefined) return { tip: null, disabled: false, press: () => {} };
  if (shell !== null) return null;
  if (terminal !== null)
    return {
      tip: dockable ? COPY.terminal.showTip : COPY.terminal.undocked,
      disabled: !dockable,
      press: (cx) => handlers.openTerminal?.(chip, cx),
    };
  return {
    tip: "Open in terminal",
    disabled: chip?.kind !== "chat",
    press: (cx) => handlers.terminal?.(chip, cx),
  };
}

function historyTip(harness) {
  if (harness.id === DEFAULT_ID) return "Session history";
  return `${harness.name} chats, all folders`;
}

export function contextRow(paint, view, handlers) {
  const { t } = paint;
  const { chip, meta } = view;
  const isChat = chip?.kind === "chat";
  const pinned = meta?.pinned === true;
  return h_flex()
    .w_full()
    .flex_none()
    .h(SIZES.chat.context)
    .px(CONTEXT_PAD)
    .gap(2)
    .items_center()
    .border_b(1)
    .border_color(t.hairline)
    .child(crumbLeft(paint, view.crumb))
    .child(
      iconButton(paint, {
        id: "chat-pin",
        icon: ICONS.pin,
        tip: pinned ? "Unpin chat" : "Pin chat",
        color: pinned ? t.blue : null,
        disabled: !isChat,
        press: (cx) => handlers.pin?.(chip.chat, !pinned, cx),
      })
    )
    .when(harnessIn(view).resume !== null, (el) =>
      el.child(
        iconButton(paint, {
          id: "chat-history",
          icon: ICONS.history,
          tip: historyTip(harnessIn(view)),
          press: (cx) => handlers.history?.(cx),
        })
      )
    )
    .child(div().flex_none().w(1).h(16).mx(4).bg(t.hairline))
    .child(
      iconButton(paint, {
        id: "chat-hide",
        icon: ICONS.hide,
        tip: "Hide chat",
        press: (cx) => handlers.hide?.(cx),
      })
    );
}

export function pageLinks(paint, page, handlers, view, dockable) {
  const { t, fonts } = paint;
  const backing = handlers.back !== undefined;
  const activeKey = backing ? "terminal" : page;
  const link = ({ key, id, label, tip = null, disabled = false, press }) => {
    const active = key === activeKey;
    return inFont(h_flex(), fonts.small)
      .id(id)
      .px(6)
      .py(2)
      .gap(4)
      .items_center()
      .rounded(SIZES.radius.hint)
      .text_size(TYPE.small.hint)
      .text_color(active ? t.blue : t.t3)
      .when(tip !== null, (el) => el.tooltip(tip))
      .when(disabled, (el) => el.opacity(0.4))
      .when(active, (el) => el.bg(t.raise2).border(1).border_color(t.ring))
      .when(!active && !disabled, (el) =>
        el
          .cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.blue))
          .on_click((_event, cx) => press(cx))
      )
      .child(image(PAGE_ICONS[key]).flex_none().w(LINK_ICON).h(LINK_ICON))
      .child(label.toUpperCase());
  };
  const pageLink = (name) => {
    const press =
      backing && name === "chat" ? (cx) => handlers.back(cx) : (cx) => handlers.page?.(name, cx);
    return link({ key: name, id: `chat-page-${name}`, label: PAGE_LABELS[name], press });
  };
  const action = terminalAction(view, handlers, dockable);
  return h_flex()
    .flex_none()
    .items_center()
    .gap(2)
    .children(CHAT_PAGES.map(pageLink))
    .when(action !== null, (el) =>
      el.child(link({ key: "terminal", id: "chat-terminal", label: "Terminal", ...action }))
    );
}
