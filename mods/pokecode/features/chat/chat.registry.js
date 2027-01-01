import { v_flex } from "gpui-base";
import { renderProgressPage } from "../progress/components/page.js";
import { renderRadioPage } from "../radio/components/page/page.js";
import { renderUsagePage } from "../usage/components/page.js";
import { mascotImage } from "../../shared/ui/mascot/mascot.js";
import { DEFAULT_ID, capable } from "../../shared/lib/harness/harness.js";
import { COPY, ELSEWHERE_TEXT, HERE_TEXT, UNREADABLE_TITLE } from "./chat.constants.js";
import { agentBody, emptyBody, shellBody, terminalCard } from "./components/body.js";
import { skeleton, stateCard } from "./components/state-card.js";
import { askOf } from "./controllers/asks.js";
import { progressState, radioState, usageState } from "./utils/page-state.js";
import { canType, harnessIn, unreadableText } from "./utils/harness.js";

function handlersOf(chat) {
  const { handlers = {} } = chat.props;
  return handlers;
}

function cardText(view, key) {
  const harness = harnessIn(view);
  if (!canType(harness)) return ELSEWHERE_TEXT[key](harness.name);
  if (harness.id === DEFAULT_ID || !Object.hasOwn(HERE_TEXT, key)) return COPY[key].text;
  return HERE_TEXT[key](harness.name);
}

function showTerminalAction(chat, view) {
  return {
    id: "chat-open-terminal",
    label: COPY.terminal.show,
    primary: true,
    press: (cx) => handlersOf(chat).openTerminal?.(view.chip, cx),
  };
}

function movedAction(chat, view) {
  if (!capable(harnessIn(view), "engineChat")) return showTerminalAction(chat, view);
  return {
    id: "chat-bring-back",
    label: COPY.moved.action,
    primary: true,
    press: (cx) => handlersOf(chat).bringBack?.(view.chatId, cx),
  };
}

const unlessAsked = (render) => (chat, view, paint) => {
  const guest = view.terminal !== null && harnessIn(view).id !== DEFAULT_ID;
  if (guest && askOf(chat, view) !== null) return v_flex().flex_1().min_h_0();
  return render(chat, view, paint);
};

function reasonCard(chat, view, paint, extra = []) {
  const { engine } = chat.props;
  return stateCard(paint, {
    art: mascotImage(view.chip?.mascot, "sleep"),
    title: engine.title,
    text: engine.text,
    actions: [
      ...engine.actions.map(({ key, label, disabled }) => ({
        id: `chat-reason-${key}`,
        label,
        disabled,
        primary: true,
        press: (cx) => handlersOf(chat).engine?.(key, engine, cx),
      })),
      ...extra,
    ],
  });
}

export const BODY_BY_KIND = {
  usage: (chat, _view, paint) => {
    const handlers = handlersOf(chat);
    return renderUsagePage(usageState(chat, paint), {
      openChat: (chatId, cx) => handlers.openChat?.(chatId, cx),
    });
  },
  progress: (chat, _view, paint) => {
    const handlers = handlersOf(chat);
    return renderProgressPage(
      { ...progressState(chat, paint), focus: chat.progressFocus },
      {
        topic: (topic, cx) => handlers.progressTopic?.(topic, cx),
        openHelper: (key, cx) => handlers.openHelper?.(key, cx),
      }
    );
  },
  radio: (chat, _view, paint) =>
    renderRadioPage(radioState(chat, paint), chat.props.radio?.handlers ?? {}),
  agent: (chat, _view, paint) => agentBody(chat, paint),
  none: (chat, view, paint) => {
    const create = {
      id: "chat-new",
      label: COPY.noChats.action,
      primary: !chat.props.engine,
      press: (cx) => handlersOf(chat).newClaudeTab?.(cx),
    };
    if (chat.props.engine) return reasonCard(chat, view, paint, [create]);
    return stateCard(paint, {
      art: mascotImage(undefined, "sleep"),
      title: COPY.noChats.title,
      text: COPY.noChats.text,
      actions: [create],
    });
  },
  terminal: (chat, view, paint) => terminalCard(paint, view, handlersOf(chat)),
  shell: (chat, view, paint) => {
    if (chat.props.engine) return reasonCard(chat, view, paint);
    return shellBody(chat, paint, view, handlersOf(chat));
  },
  unidentified: (chat, view, paint) =>
    stateCard(paint, {
      art: mascotImage(view.chip?.mascot, "large"),
      title: COPY.unidentified.title,
      text: cardText(view, "unidentified"),
      actions: [showTerminalAction(chat, view)],
    }),
  unreadable: (chat, view, paint) =>
    stateCard(paint, {
      art: mascotImage(view.chip?.mascot, "sleep"),
      title: UNREADABLE_TITLE,
      text: unreadableText(harnessIn(view).id),
      actions: [showTerminalAction(chat, view)],
    }),
  fresh: unlessAsked((_chat, view, paint) =>
    stateCard(paint, {
      art: mascotImage(view.chip?.mascot, "large"),
      title: canType(harnessIn(view)) ? COPY.newTab.title : COPY.quiet.title,
      text: cardText(view, "newTab"),
    })
  ),
  waiting: unlessAsked((_chat, view, paint) =>
    stateCard(paint, {
      art: mascotImage(view.chip?.mascot, "large"),
      title: COPY.waiting.title,
      text: cardText(view, "waiting"),
    })
  ),
  moved: (chat, view, paint) => {
    if (chat.props.engine) return reasonCard(chat, view, paint);
    return stateCard(paint, {
      art: mascotImage(view.chip?.mascot, "sleep"),
      title: COPY.moved.title,
      text: cardText(view, "moved"),
      actions: [movedAction(chat, view)],
    });
  },
  disconnected: (chat, view, paint) => {
    if (chat.props.engine) return reasonCard(chat, view, paint);
    const handlers = handlersOf(chat);
    return stateCard(paint, {
      art: mascotImage(view.chip?.mascot, "sleep"),
      title: COPY.lost.title,
      text: COPY.link(view.transport),
      actions: [
        {
          id: "chat-reconnect",
          label: COPY.lost.retry,
          primary: true,
          press: (cx) => handlers.retry?.(cx),
        },
      ],
    });
  },
  loading: (_chat, _view, paint) => skeleton(paint),
  empty: unlessAsked(emptyBody),
};
