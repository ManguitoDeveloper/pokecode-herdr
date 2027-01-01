/** @import { Chat } from "../chat.js" */
import { linkLive } from "../../../shared/utils/last-seen.js";

/** @param {Chat} chat */
export function radioState(chat, paint) {
  const { look, radio = null } = chat.props;
  return {
    look,
    fonts: paint.fonts,
    map: radio?.map,
    radio: radio?.view,
    status: radio?.status ?? null,
    folder: radio?.folder,
    denied: radio?.denied === true,
    thumbOf: radio?.thumbOf,
    ui: radio?.ui,
    width: chat.props.rect?.width,
    focus: chat.radioFocus,
    scroll: chat.radioScroll,
  };
}

/** @param {Chat} chat */
export function progressState(chat, paint) {
  const { look, progress = {} } = chat.props;
  const key = progress.key ?? "";
  return {
    look,
    fonts: paint.fonts,
    hasChat: progress.hasChat !== false,
    mascot: progress.mascot,
    engineSilent: progress.engineSilent === true,
    progress: progress.model ?? null,
    helpers: progress.helpers ?? [],
    scroll: chat.progressScrolls.get(key),
  };
}

function usageSlice(state) {
  return {
    usage: state?.usage ?? null,
    summaries: state?.summaries ?? new Map(),
    hidden: state?.hidden ?? null,
  };
}

/** @param {Chat} chat */
export function usageState(chat, paint) {
  const { state, look, usage = {} } = chat.props;
  return {
    look,
    fonts: paint.fonts,
    limits: usage.limits ?? state?.limits ?? null,
    ...usageSlice(state),
    chatIds: usage.chatIds ?? [],
    dismissedTier: usage.dismissedTier ?? null,
    bannerAt: usage.bannerAt,
    now: Date.now(),
    live: linkLive(chat.props.link?.lostAt?.() ?? null, Date.now()),
  };
}
