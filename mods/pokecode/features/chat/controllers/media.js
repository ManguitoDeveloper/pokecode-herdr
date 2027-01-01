/** @import { Chat } from "../chat.js" */
import { appHome, home } from "herdr";
import { exec } from "../../../shared/lib/io/commands.js";
import { capable } from "../../../shared/lib/harness/harness.js";
import { createGuard } from "../../bench/guard.js";
import { transcriptOf } from "../components/images/images.model.js";
import { createChatImages } from "../components/images/images.js";
import { createChatFiles } from "../components/files/files.js";
import { createChatGallery } from "../components/images/controllers/gallery.js";
import { MEDIA_EDGE, MEDIA_ROOT, MEDIA_TOOL, READING_PAD } from "../chat.constants.js";
import { windowOf } from "../utils/items.js";
import { historyScope } from "../utils/scope.js";
import { harnessIn } from "../utils/harness.js";
import { safely } from "../../../shared/lib/io/safely.js";

/** @param {Chat} chat */
function tilesChanged(chat) {
  chat.mediaRev += 1;
  chat.mediaSignal.fire();
}

/** @param {Chat} chat */
export function makeMedia(chat, cx) {
  const root = appHome();
  chat.media = createChatImages({
    exec,
    home: home(),
    root: `${root}/${MEDIA_ROOT}`,
    appHome: root,
    tool: `${root}/${MEDIA_TOOL}`,
    guard: createGuard({ exec }),
    timer: cx.timer,
    onChange: () => tilesChanged(chat),
  });
  chat.files = createChatFiles({
    exec,
    home: home(),
    onChange: () => tilesChanged(chat),
    reveal: (target) => chat.props.handlers?.revealFile?.(target),
  });
  chat.gallery = createChatGallery({
    cx,
    media: chat.media,
    onWorkbench: (path) => chat.props.handlers?.openFile?.({ path }),
  });
  cx.spawn(async (task) => {
    for (;;) {
      await chat.mediaSignal.wait();
      try {
        if (chat.mediaDue) syncMedia(chat);
      } catch {
        chat.mediaDue = false;
      }
      chat.mediaDue = false;
      safely("media", () => chat.retain(task));
      if (chat.props.open) task.notify();
    }
  });
}

export function mediaSource({ terminal = null, meta = null, chip = null }) {
  if (!capable(harnessIn({ chip }), "engineChat"))
    return { path: null, cwd: terminal?.cwd ?? meta?.cwd ?? null };
  return transcriptOf({ terminal, meta, home: home() });
}

/** @param {Chat} chat */
export function syncMedia(chat, view = chat.derive()) {
  if (chat.media === null) return;
  const { path, cwd } = mediaSource(view);
  const items = windowOf(chat, view).items;
  const scope = cwd ?? historyScope(chat).cwd;
  chat.media.sync({ items, transcript: path, cwd: scope });
  chat.files.sync({ items, cwd: scope, roots: chat.props.roots ?? {} });
  const { open, page = "chat" } = chat.props;
  if (chat.gallery.isOpen() && (!open || page !== "chat" || !chat.gallery.holds(view.uiKey)))
    chat.gallery.close();
}

/** @param {Chat} chat */
export function mediaTick(chat, view, items) {
  if (chat.media === null) return;
  const sig = `${view.uiKey}|${items.length}|${items[0]?.id}|${items[items.length - 1]?.id}`;
  if (sig === chat.ui.mediaSig) return;
  chat.ui.mediaSig = sig;
  chat.mediaDue = true;
  chat.mediaSignal.fire();
}

/** @param {Chat} chat */
export function mediaContext(chat, view) {
  if (chat.media === null) return null;
  return {
    tilesOf: (item) => chat.media.tilesOf(item),
    open: (tiles, id, cx) => chat.gallery.open(tiles, id, cx, view.uiKey),
    focus: chat.gallery.returnTarget(),
    width: Math.max(0, (chat.props.rect?.width ?? 0) - 2 * READING_PAD.x - MEDIA_EDGE),
  };
}

/** @param {Chat} chat */
export function filesContext(chat) {
  if (chat.files === null) return null;
  return {
    cardsOf: (item) => chat.files.cardsOf(item),
    describe: (item, path) => chat.files.describe(item, path),
    open: (card) => chat.files.open(card),
  };
}
