/** @import { Chat } from "./chat.js" */
import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { footerHints, headerBand, paintOf } from "../../shared/ui/bands.js";
import { DOCK_GAP, DOCK_PAD } from "../../shared/ui/composer-box.js";
import {
  INSTANT,
  fadePolicy,
  glassSurface,
  shield,
  transitionPolicy,
} from "../../shared/ui/glass.js";
import { composerHints, hintsFor } from "../../shared/utils/hints.js";
import { menuPopup } from "../../shared/ui/menu-list.js";
import { SIZES, TYPE } from "../../shared/theme/tokens.js";
import { textOf } from "../../shared/ui/text.js";
import { CHAT_ID, DOCKED_KINDS, FADE_IN } from "./chat.constants.js";
import { bodyKind, pageDetail } from "./chat.model.js";
import { BODY_BY_KIND } from "./chat.registry.js";
import { renderChips } from "./components/chips.js";
import { contextRow, pageLinks } from "./components/context-row.js";
import { dock } from "./components/dock.js";
import { galleryView, historyDropdown, tabMenuDropdown } from "./components/overlays.js";
import { transcript } from "./components/transcript.js";
import { sweepSending } from "./controllers/asks.js";
import { settle } from "./controllers/sync.js";
import {
  dismissChatMenu,
  keyChatMenu,
  openChatMenu,
  pickChatMenu,
} from "./controllers/context-menu.js";
import { resumeLoad, stepAnchor } from "./controllers/wheel.js";
import { chipMenu } from "./utils/chip-menu.js";
import { historyScope, tabScope } from "./utils/scope.js";
import {
  askingText,
  canAnswer,
  canStop,
  canType,
  elsewhereText,
  harnessIn,
  offersReader,
} from "./utils/harness.js";

const shielded = (el) => el.on_mouse_down("left", shield);

/** @param {Chat} chat */
function renderBody(chat, view, paint, kind) {
  const render = BODY_BY_KIND[kind];
  if (render === undefined) return transcript(chat, view, paint);
  return shielded(
    v_flex()
      .size_full()
      .child(render(chat, view, paint))
  );
}

/** @param {Chat} chat */
function composerState(chat, view, terminal) {
  const state = view.meta?.state;
  const readOnly = view.chat.readOnly === true || (chat.props.composerReason ?? null) !== null;
  const harness = harnessIn(view);
  return {
    working: (state === "working" || state === "starting") && canStop(harness),
    blocked: state === "blocked" && canAnswer(harness),
    readOnly,
    terminal,
  };
}

/** @param {Chat} chat */
function footerOf(chat, view, kind, composed, inTerminal) {
  if (kind === "agent") return null;
  if (kind === "usage") return footerHints(hintsFor("usage"), chat.props.look, SIZES.radius.drawer);
  if (kind === "progress")
    return footerHints(hintsFor("progress"), chat.props.look, SIZES.radius.drawer);
  if (kind === "radio") return footerHints(hintsFor("radio"), chat.props.look, SIZES.radius.drawer);
  if (kind === "shell") return footerHints(hintsFor("shell"), chat.props.look, SIZES.radius.drawer);
  if (composed)
    return footerHints(
      composerHints(composerState(chat, view, inTerminal)),
      chat.props.look,
      SIZES.radius.drawer
    );
  return footerHints(hintsFor("chat"), chat.props.look, SIZES.radius.drawer);
}

/** @param {Chat} chat */
function content(chat, view, paint) {
  const { page = "chat", agent = null, handlers = {}, look, rect } = chat.props;
  const kind = bodyKind({
    page,
    chip: view.chip,
    meta: view.meta,
    chat: view.chat,
    connected: view.connected,
    terminal: view.terminal,
    shell: view.shell,
    items: view.items,
    readable: offersReader(chat.props.link, harnessIn(view).id),
  });
  const docked = page === "chat" && DOCKED_KINDS.includes(kind);
  const composed = composedFor(chat, view, kind);
  const footer = footerOf(chat, view, kind, composed, view.terminal !== null);
  const note = boxNote(chat, view, kind, composed);
  handlers.composed?.(composed);
  sweepSending(chat, view);
  chat.rename?.sync(view.chips);
  const body = v_flex()
    .size_full()
    .relative()
    .child(
      shielded(renderChips(view.chips, chipHandlers(chat, handlers), look, rect.width, chat.rename))
    )
    .child(
      shielded(
        contextRow(paint, view, {
          ...handlers,
          history: () => chat.history?.toggle(historyScope(chat)),
        })
      )
    )
    .child(
      shielded(
        headerBand({
          title: pageDetail(page, agent, chat.props.progress?.model?.topic ?? null),
          right: pageLinks(paint, page, handlers, view, chat.props.dockable === true),
          look,
        })
      )
    )
    .child(
      v_flex()
        .flex_1()
        .min_h_0()
        .child(renderBody(chat, view, paint, kind))
    )
    .when(docked, (el) => el.child(shielded(dock(chat, view, paint))))
    .when(note !== null, (el) => el.child(shielded(noteLine(paint, note))))
    .when(composed, (el) =>
      el.child(shielded(div().flex_none().px(DOCK_PAD).pb(DOCK_GAP).child(chat.props.composer)))
    )
    .when(footer !== null, (el) =>
      el.child(shielded(footer.on_size_change((size) => handlers.footer?.(size.height))))
    );
  return withOverlays(chat, body, view, paint);
}

/** @param {Chat} chat */
function withOverlays(chat, body, view, paint) {
  const { page = "chat", rect } = chat.props;
  return body
    .when(chat.history?.isOpen() === true, (el) =>
      el.child(shielded(historyDropdown(chat, paint, rect)))
    )
    .when(chat.tabMenu?.isOpen() === true, (el) =>
      el.child(shielded(tabMenuDropdown(chat, view.chips, rect, paint)))
    )
    .when(chat.gallery?.isOpen() === true && page === "chat", (el) =>
      el.child(galleryView(chat, paint, rect))
    )
    .when(chat.menu !== null, (el) => el.child(contextMenu(chat, paint)));
}

/** @param {Chat} chat */
function contextMenu(chat, paint) {
  const { rect, look } = chat.props;
  return menuPopup({
    id: "chat-menu",
    menu: chat.menu,
    origin: { x: rect.left, y: rect.top },
    paint,
    look,
    focus: chat.menuFocus,
    onPick: (item, cx) => pickChatMenu(chat, item, cx),
    onKey: (event, cx) => keyChatMenu(chat, event, cx),
    onDismiss: (cx) => dismissChatMenu(chat, cx),
  });
}

/** @param {Chat} chat */
function composedFor(chat, view, kind) {
  const { composer = null } = chat.props;
  return composer !== null && takesMessages(chat, view, kind) && canType(harnessIn(view));
}

/** @param {Chat} chat */
function takesMessages(chat, view, kind) {
  const { page = "chat" } = chat.props;
  return (
    page === "chat" && (view.chip?.kind === "chat" || view.terminal !== null) && kind !== "moved"
  );
}

/** @param {Chat} chat */
function boxNote(chat, view, kind, composed) {
  const harness = harnessIn(view);
  if (composed) {
    if (canAnswer(harness) || view.meta?.state !== "blocked") return null;
    return { id: "chat-asking", ink: "amber", text: askingText(harness) };
  }
  if (canType(harness) || !takesMessages(chat, view, kind)) return null;
  return { id: "chat-elsewhere", ink: "t3", text: elsewhereText(harness.id) };
}

function noteLine(paint, { id, ink, text }) {
  return textOf(paint.fonts, "body", TYPE.body.name, paint.t[ink], text)
    .id(id)
    .flex_none()
    .w_full()
    .py(DOCK_PAD)
    .text_center();
}

/** @param {Chat} chat */
function chipHandlers(chat, handlers) {
  const select = (chip, cx) => {
    if (chat.rename?.press(chip) === true) return;
    handlers.select?.(chip, cx);
  };
  const menu = (chip, at, cx) => {
    const env = { handlers, rename: chat.rename, dockable: chat.props.dockable === true };
    openChatMenu(chat, at, chipMenu(chip, env), cx);
  };
  return {
    ...handlers,
    select,
    menu,
    newTab: () => chat.tabMenu?.toggle(tabScope(chat)),
    mark: (chip) => chat.marks.entity(chip.key),
  };
}

/** @param {Chat} chat */
export function build(chat, cx) {
  const { rect, look, parked = false } = chat.props;
  const paint = paintOf(look);
  if (!rect || !paint) return div();
  if (parked) return surface(chat, paint, div(), { blur: null, world: null });
  const view = chat.derive();
  settle(chat, view, cx);
  if (resumeLoad(chat, view)) stepAnchor(chat, cx);
  const { blur = null, world = null } = chat.props;
  return surface(chat, paint, content(chat, view, paint), { blur, world });
}

/** @param {Chat} chat */
function surface(chat, paint, content, { blur, world }) {
  const {
    rect,
    open = false,
    parked = false,
    swap = false,
    zoom = 1,
    inner = INSTANT,
  } = chat.props;
  const move = transitionPolicy(paint.reduceMotion || swap, "chat");
  const fade = fadePolicy(paint.reduceMotion || swap, "chat");
  return glassSurface({
    id: CHAT_ID,
    rect,
    token: "glassChat",
    t: paint.t,
    style: paint.style,
    frame: paint.frame,
    blur,
    world,
    zoom,
    shielded: parked,
    transitions: [["left", move]],
    inner,
    content,
  })
    .opacity(open ? FADE_IN : 0)
    .transition("opacity", fade);
}
