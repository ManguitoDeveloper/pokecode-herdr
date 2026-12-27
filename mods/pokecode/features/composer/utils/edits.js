import { NO_LINK } from "../composer.constants.js";

export const contentOf = (state) => state.content?.() ?? state.value();
export const rangeOf = (state) => state.selected_range?.() ?? null;
export const tokensOf = (state) => state.tokens?.() ?? [];
export const messageOf = (error) => String(error?.message ?? error);
export const changeKey = (chat, field) => `${chat}:${field}`;
export function replyKey(request) {
  const { harness } = request.args;
  const first = Object.values(request.args)[0];
  return [request.op, harness, first].filter((part) => part !== undefined).join(":");
}

export function sendMode(stopping, sendable) {
  if (stopping) return "stop";
  if (sendable) return "send";
  return "off";
}

export function ask(link, op) {
  if (!link) return Promise.reject(new Error(NO_LINK));
  return link.request(op.op, op.args);
}

export function enterEvent(secondary) {
  return {
    key: "enter",
    keystroke: "enter",
    modifiers: {
      shift: false,
      platform: secondary === true,
      control: false,
      alt: false,
      function: false,
    },
  };
}

export function freshTrack(state) {
  return { prev: "", value: state.value(), prevContent: null, content: contentOf(state) };
}
