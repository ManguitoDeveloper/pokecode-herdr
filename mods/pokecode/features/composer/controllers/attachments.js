/** @import { Composer } from "../composer.js" */
import { appHome, shared } from "herdr";
import { exec } from "../../../shared/lib/io/commands.js";
import { MOD_DIR } from "../../../shared/assets/assets.js";
import { isMentionable } from "../../../shared/utils/file-names.js";
import { refusedNotice } from "../../bench/guard.js";
import { fileRef, refsOf } from "../../bench/refs.js";
import { createPreviews } from "../components/attach/attach.js";
import {
  mentionedImages,
  nextHover,
  withoutMention,
  withoutToken,
} from "../components/attach/attach.model.js";
import { PREVIEW_DIR, TOOLS_DIR } from "../composer.constants.js";
import {
  ATTACH_KEY,
  LONG_PATH_NOTICE,
  MAX_ATTACHMENTS,
  attachEdits,
  attachItems,
  baseName,
  fileToken,
  filesOf,
  imageToken,
  isImagePath,
  linkToken,
  readClipboardImages,
  tooLong,
} from "../composer.model.js";
import { EDITS } from "../composer.registry.js";
import { contentOf, messageOf, rangeOf, tokensOf } from "../utils/edits.js";
import { inTerminal, refuse, remember } from "./draft.js";
import { pasteDir } from "./requests.js";

/** @param {Composer} composer */
export function previewsOf(composer) {
  if (composer.loaded === null) {
    const root = appHome();
    composer.loaded = createPreviews({
      exec,
      dir: `${root}/${MOD_DIR}/${PREVIEW_DIR}`,
      home: root,
      tools: `${root}/${TOOLS_DIR}`,
      onChange: () => composer.markDirty(),
    });
  }
  return composer.loaded;
}

/** @param {Composer} composer */
function refuseLong(composer) {
  composer.error = LONG_PATH_NOTICE;
  composer.markDirty();
}

/** @param {Composer} composer */
function fits(composer, path, relative) {
  if (!tooLong(path, composer.props.cwd, relative)) return true;
  refuseLong(composer);
  return false;
}

/** @param {Composer} composer */
export function addImage(composer, path) {
  if (
    composer.images.length >= MAX_ATTACHMENTS ||
    composer.images.some((item) => item.path === path) ||
    !isMentionable(path)
  )
    return;
  composer.counter += 1;
  composer.images = [
    ...composer.images,
    { id: `image-${composer.counter}`, path, name: baseName(path) },
  ];
  if (!inTerminal(composer)) {
    composer.state.replace_with_token(imageToken(path));
    composer.state.replace(" ");
  }
  previewsOf(composer).want(path);
  remember(composer);
}

/** @param {Composer} composer */
export function addFile(composer, path, relative = null) {
  const files = filesOf(tokensOf(composer.state));
  if (
    files.includes(path) ||
    files.length >= MAX_ATTACHMENTS ||
    !isMentionable(path) ||
    !fits(composer, path, relative)
  )
    return;
  composer.state.replace_with_token(fileToken(path, composer.props.cwd));
  composer.state.replace(" ");
  previewsOf(composer).want(path);
  remember(composer);
}

/** @param {Composer} composer */
export function addLink(composer, url, title) {
  const token = linkToken(url, title);
  if (tokensOf(composer.state).some((span) => span.token?.id === token.id)) return;
  composer.state.replace_with_token(token);
  composer.state.replace(" ");
  remember(composer);
}

/** @param {Composer} composer */
export function addText(composer, text) {
  const before = composer.state.value().slice(0, rangeOf(composer.state)?.end);
  if (before !== "" && !/\s$/.test(before)) composer.state.replace(" ");
  composer.state.replace(`${text} `);
  remember(composer);
}

/** @param {Composer} composer */
export function watchMentions(composer) {
  if (!inTerminal(composer)) return;
  for (const item of mentionedImages(composer.state.value(), composer.props.cwd)) {
    if (previewsOf(composer).infoOf(item.path) === null) previewsOf(composer).want(item.path);
  }
}

/** @param {Composer} composer */
export function attachWaiting(composer) {
  const found = attachItems(shared(ATTACH_KEY), composer.lastAttach, composer.props.cwd);
  return found.seq > composer.lastAttach;
}

/** @param {Composer} composer */
export function takeAttach(composer) {
  const found = attachItems(shared(ATTACH_KEY), composer.lastAttach, composer.props.cwd);
  composer.lastAttach = found.seq;
  if (found.tooLong) refuseLong(composer);
  if (found.items.length === 0) return;
  for (const edit of attachEdits(found.items, {
    terminal: inTerminal(composer),
    cwd: composer.props.cwd,
  }))
    EDITS[edit.type](composer, edit);
  watchMentions(composer);
  remember(composer);
  composer.dirty = true;
}

/** @param {Composer} composer */
export function attachPath(composer, path) {
  if (isImagePath(path)) addImage(composer, path);
  if (!isImagePath(path)) addFile(composer, path);
  remember(composer);
  composer.dirty = true;
}

/** @param {Composer} composer */
export function hoverFrom(composer, id, hovered, cx) {
  const next = nextHover(composer.hover, id, hovered);
  if (next === composer.hover) return;
  composer.hover = next;
  cx.notify();
}

/** @param {Composer} composer */
export function removeAttachment(composer, item, cx) {
  if (item.source === "image")
    composer.images = composer.images.filter((entry) => entry.path !== item.path);
  const content = contentOf(composer.state);
  let next = withoutToken(content, item.id);
  if (item.source === "text") next = withoutMention(content, item.raw);
  if (next !== content) composer.state.set_value(next);
  if (composer.hover === item.id) composer.hover = null;
  remember(composer);
  cx.notify();
}

/** @param {Composer} composer */
function whenShown(composer, chat, work) {
  if (composer.props.chat === chat) {
    work();
    return;
  }
  composer.late.set(chat, [...(composer.late.get(chat) ?? []), work]);
}

/** @param {Composer} composer */
export function attachGuarded(composer, paths, cx, add) {
  const refs = refsOf(paths.map((path) => fileRef({ path })));
  const { chat } = composer.props;
  cx.spawn(async (task) => {
    const { allowed, notices } = await composer.pathGuard.attachable(refs);
    whenShown(composer, chat, () => {
      for (const ref of allowed) add(ref.path);
    });
    if (notices.length > 0) refuse(composer, chat, refusedNotice(notices));
    composer.dirty = true;
    task.notify();
  });
}

/** @param {Composer} composer */
export function drop(composer, paths, cx) {
  attachGuarded(composer, paths, cx, (path) => attachPath(composer, path));
  composer.state.focus();
  cx.notify();
}

/** @param {Composer} composer */
function addPasted(composer, paths, own, cx) {
  for (const path of paths.filter((entry) => entry.startsWith(own))) addImage(composer, path);
  const files = paths.filter((entry) => !entry.startsWith(own));
  if (files.length > 0) attachGuarded(composer, files, cx, (path) => attachPath(composer, path));
}

/** @param {Composer} composer */
export function pasteImage(composer, cx) {
  if (composer.images.length >= MAX_ATTACHMENTS) return;
  composer.counter += 1;
  const id = `${Date.now()}-${composer.counter}`;
  const { chat } = composer.props;
  const dir = pasteDir(composer);
  cx.spawn(async (task) => {
    try {
      const paths = await readClipboardImages({ exec, dir, id });
      whenShown(composer, chat, () => addPasted(composer, paths, `${dir}/`, task));
    } catch (error) {
      refuse(composer, chat, messageOf(error));
    }
    task.notify();
  });
}
