import { nameOf } from "../../../shared/lib/sessions/chat-names.js";
import {
  pickResult,
  popupItems,
  popupNav,
  popupRequest,
  popupRows,
  renderPopup,
} from "../../composer/components/popups/popups.js";
import { DEFAULT_ID } from "../../../shared/lib/harness/harness.js";
import { NO_LINK, chatsFailure, chatsRefusal } from "../../../shared/lib/harness/chat-list.js";

const FOCUS_DELAY_MS = 50;
const REPRESS_MS = 250;

const messageOf = (error) => String(error?.message ?? error);

export function createChatHistory({
  cx,
  getLink,
  getNames = () => ({}),
  getHarness = () => DEFAULT_ID,
  getTab = () => null,
  focus,
  onOpen,
  now = Date.now,
}) {
  let shown = null;
  let runs = 0;
  let closedAt = -Infinity;

  const contextOf = (scope) => ({
    cwd: scope.cwd,
    project: scope.project,
    current: scope.session,
    now: shown?.now ?? now(),
  });

  async function replyOf(link, kind, request) {
    if (kind !== "chats") return link.request(request.op, request.args);
    const refusal = chatsRefusal(link, request.args.harness);
    if (refusal !== null) throw new Error(refusal);
    return link.request(request.op, request.args).catch((error) => {
      throw new Error(chatsFailure(error, link));
    });
  }

  async function fetchItems(kind, scope) {
    const link = getLink();
    if (!link) throw new Error(NO_LINK);
    const request = popupRequest(kind, contextOf(scope));
    const names = getNames();
    return popupItems(kind, await replyOf(link, kind, request)).map((item) => ({
      ...item,
      title: nameOf(names, item.session) ?? item.title,
    }));
  }

  function load(kind, scope, run) {
    cx.spawn(async (task) => {
      try {
        const items = await fetchItems(kind, scope);
        if (run === runs && shown !== null) shown.items = items;
      } catch (error) {
        if (run === runs && shown !== null) shown.failed = messageOf(error);
      }
      if (run === runs && shown !== null) shown.loading = false;
      task.notify();
    });
  }

  function open(scope) {
    runs += 1;
    const kind = getHarness() === DEFAULT_ID ? "history" : "chats";
    shown = {
      kind,
      scope,
      tab: getTab(),
      items: [],
      nav: popupNav(),
      loading: true,
      failed: false,
      now: now(),
    };
    load(kind, scope, runs);
    cx.timer.after(FOCUS_DELAY_MS, () => focus.focus());
    cx.notify();
  }

  function close() {
    if (shown === null) return;
    shown = null;
    closedAt = now();
    cx.notify();
  }

  function follow() {
    if (shown?.kind !== "chats" || shown.tab === getTab()) return;
    shown = null;
    cx.notify();
  }

  function toggle(scope) {
    if (shown !== null) {
      close();
      return;
    }
    if (now() - closedAt < REPRESS_MS) return;
    open(scope);
  }

  function pick(row) {
    if (shown === null || !row) return;
    const { kind, scope } = shown;
    const result = pickResult(kind, row, contextOf(scope));
    close();
    if (result.request !== null) onOpen(result.request.args);
  }

  function view(look) {
    if (shown === null) return null;
    const state = shown;
    const context = contextOf(state.scope);
    const rows = popupRows(state.kind, state.items, state.nav.query, context);
    const handlers = {
      pick: (row) => pick(row),
      change: (nav) => {
        state.nav = nav;
        cx.notify();
      },
      close,
    };
    return renderPopup(
      state.kind,
      {
        items: state.items,
        nav: state.nav,
        context,
        loading: state.loading,
        failed: state.failed,
        look,
        focus,
      },
      handlers
    );
  }

  return { open, close, toggle, follow, view, isOpen: () => shown !== null };
}
