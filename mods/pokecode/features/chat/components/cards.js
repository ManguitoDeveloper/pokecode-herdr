import { div, image, svg } from "gpui-kit";
import { TextView, h_flex, v_flex } from "gpui-base";
import { MOTION, SIZES, SPINNER, TYPE, chromeOf } from "../../../shared/theme/tokens.js";
import { commandView, shortLine } from "../utils/display-text.js";
import { glyph, inFont, paintOf } from "../../../shared/ui/bands.js";
import { plainMarkdown } from "../utils/plain-markdown.js";
import { splitStreaming } from "../utils/stream-md.js";
import { formatTokens } from "../../../shared/utils/format.js";
import { mascotImage, mascotWalk } from "../../../shared/ui/mascot/mascot.js";
import { mascotArt, mascotPicture } from "../../../shared/lib/harness/mascot-art.js";
import { trainerPortrait } from "../../../shared/lib/roster/portraits/portraits.js";
import { CARD_LABELS } from "../utils/card-menu.js";
import { withCardMenu } from "../controllers/card-menu.js";
import { deliveryOf } from "../utils/delivery.js";
import { OWNER_ICON, looksLikeCode, partsOf } from "../utils/user-bubble.js";
import {
  TAIL_REACH,
  TAIL_ROWS,
  speechSkin,
  speechTail,
} from "../../../shared/ui/frames/components/speech.js";
import { BUBBLE_BORDER, BUBBLE_TAIL_INSET } from "../../../shared/ui/frames/utils/tag-fit.js";
import { SPEECH } from "../../../shared/theme/window-skin.js";
import { CLASSIC, PLAIN, SPEECH as SPEECH_FAMILY } from "../../../shared/theme/frame-kinds.js";
import { frameInsets, frameOf } from "../../../shared/ui/frames/frames.js";
import { framedBox } from "../../../shared/ui/style-kit.js";
import { spriteOf } from "../../../shared/assets/assets.js";
import { pulsing, spinning } from "../../../shared/ui/pulse.js";
import { BUBBLE_STYLE, linkRows, mediaGrid, panelStyle } from "./images/images.view.js";
import { fileStrip } from "./files/files.view.js";
import { withoutCardLines } from "./files/files.model.js";

export const ITEM_GAP = 12;
export const PREVIEW_LINES = 8;

function plural(count, word) {
  if (count === 1) return `${count} ${word}`;
  return `${count} ${word}s`;
}

export const LABELS = Object.freeze({
  copy: CARD_LABELS.copy,
  copied: "Copied",
  copyOutput: CARD_LABELS.copyOutput,
  reuse: CARD_LABELS.reuse,
  remove: "Remove",
  sendNow: "Send now",
  pasted: "PASTED",
  outputPanel: "OUTPUT",
  taskDone: (summary) => `Background task finished: ${summary}`,
  via: (sender) => `via ${sender}`,
  showAll: (count) => `Show all ${plural(count, "line")}`,
  input: "IN",
  output: "OUT",
  running: "Running",
  failed: "failed",
  noOutput: "No output",
  cut: "Output was cut here",
  working: "Working",
  stop: "Stop",
  thinking: "Thinking",
  queued: "QUEUED",
  error: "ERROR",
  reset: "New conversation",
  compacted: "Conversation compacted",
  showFewer: "Show fewer lines",
  moreLines: (count) => `+${plural(count, "line")}`,
  showMore: (count) => `Show ${plural(count, "more line")}`,
  thought: (seconds) => `Thought for ${seconds}s`,
  exit: (code) => `exit ${code}`,
  shells: (count) => plural(count, "shell"),
  tokens: (text) => `${text} tokens`,
  compactedBy: (before, after) => `Conversation compacted · ${before} → ${after} tokens`,
});

/** @type {[number, number]} */
const PERSON_GLYPH = [12, 11];
const LINE = TYPE.body.line / TYPE.body.text;
const INDENT = 30;
const BOX_PAD_X = 12;
const BOX_PAD_Y = 8;
const TAIL_GAP = TAIL_REACH - BUBBLE_BORDER;
const META_INSET = BUBBLE_TAIL_INSET - OWNER_ICON / 2;
const TAIL_RIGHT = BUBBLE_TAIL_INSET - TAIL_ROWS[0] / 2;
const FRAMED_PAD_X = 8;
const FRAMED_PAD_Y = 6;
const BOX_LABEL_LINE = 14;
const BOX_PROSE_STYLE = { family: "body", size: TYPE.body.text, line: LINE };
const DOT = 6;
const TOOL_ROW = 30;
const TOOL_NAME = 12.5;
const SHELL_TEXT = 11.5;
const CHECK = "mods/workspace-chrome/check.svg";
const STATUS_ICON = 14;
const EDIT_TOOLS = new Set(["Edit", "MultiEdit", "Write"]);
const LABEL_WIDTH = 28;
const ROW_PAD = 12;
const META_HEIGHT = 18;
const BLOCK_GAP = 8;
const MEGABYTE = 1048576;
const MORE_SLOT = { input: "in", output: "out", error: "err", files: "files" };
const STREAM_FIELD = { output: "stdout", error: "stderr" };
const WORKING_HEIGHT = 34;
const PULSE = { from: MOTION.pulseRange[0], to: MOTION.pulseRange[1], period: MOTION.pulseMs };

const textOr = (value) => (typeof value === "string" ? value : "");

function changeText(edit) {
  return `- ${textOr(edit?.old_string)}\n+ ${textOr(edit?.new_string)}`;
}

const INPUT_BY_TOOL = {
  Bash: (input) => input.command,
  Read: (input) => input.file_path,
  Write: (input) => `${textOr(input.file_path)}\n${textOr(input.content)}`,
  Edit: (input) => `${textOr(input.file_path)}\n${changeText(input)}`,
  MultiEdit: (input) =>
    `${textOr(input.file_path)}\n${(Array.isArray(input.edits) ? input.edits : []).map(changeText).join("\n")}`,
  NotebookEdit: (input) => input.notebook_path,
  Glob: (input) => input.pattern,
  Grep: (input) => input.pattern,
  WebFetch: (input) => input.url,
  WebSearch: (input) => input.query,
  run_command: (input) => input.CommandLine,
  read_file: (input) => input.Path,
  write_file: (input) => `${textOr(input.Path)}\n${textOr(input.Content)}`,
  edit_file: (input) =>
    `${textOr(input.Path)}\n- ${textOr(input.Target)}\n+ ${textOr(input.Replacement)}`,
  send_message: (input) => input.Message,
  ask_question: (input) => input.questions?.[0]?.question,
};

const BARE_SUMMARY_TOOLS = Object.freeze({
  read_file: true,
  write_file: true,
  edit_file: true,
  send_message: true,
  ask_question: true,
});

const finite = (value) => typeof value === "number" && Number.isFinite(value);
const pad = (value) => String(value).padStart(2, "0");

export function clockText(at) {
  if (!finite(at)) return "";
  const date = new Date(at);
  const hours = date.getHours() % 12 || 12;
  const suffix = date.getHours() < 12 ? "AM" : "PM";
  return `${hours}:${pad(date.getMinutes())} ${suffix}`;
}

export function formatDuration(ms) {
  if (!finite(ms) || ms < 0) return "";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 10000) return `${(ms / 1000).toFixed(1)}s`;
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${pad(seconds % 60)}s`;
  return `${Math.floor(minutes / 60)}h ${pad(minutes % 60)}m`;
}

export function formatBytes(bytes) {
  if (!finite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MEGABYTE) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / MEGABYTE).toFixed(1)} MB`;
}

export function isWebUrl(url) {
  return typeof url === "string" && /^https?:\/\/[^\s/]+/i.test(url);
}

export function inputText(item) {
  const input = item.input ?? {};
  const text = Object.hasOwn(INPUT_BY_TOOL, item.name) ? INPUT_BY_TOOL[item.name](input) : null;
  if (typeof text === "string") return text;
  return JSON.stringify(input, null, 2) ?? "";
}

export function previewLines(text, full) {
  const lines = String(text ?? "")
    .replace(/\n+$/, "")
    .split("\n");
  const total = lines.length;
  if (full || total <= PREVIEW_LINES) return { shown: lines.join("\n"), hidden: 0, total };
  return { shown: lines.slice(0, PREVIEW_LINES).join("\n"), hidden: total - PREVIEW_LINES, total };
}

export function moreKey(id, slot) {
  return `${id}:${MORE_SLOT[slot]}`;
}

function isOpen(context, key) {
  return context.expanded?.has(key) === true;
}

function voice(paint, name, size, color) {
  return inFont(div(), paint.fonts[name]).text_size(size).text_color(color);
}

function dot(paint, color, pulse) {
  return div()
    .flex_none()
    .w(DOT)
    .h(DOT)
    .rounded(SIZES.radius.pill)
    .bg(color)
    .when(pulse, (el) => pulsing(el, PULSE, { reduced: paint.reduceMotion }));
}

function avatar(paint, pulse, mascot) {
  return div()
    .flex_none()
    .w(INDENT)
    .h(TYPE.body.line)
    .flex()
    .items_center()
    .child(
      mascotImage(mascot, "small").when(pulse, (el) =>
        pulsing(el, PULSE, { reduced: paint.reduceMotion })
      )
    );
}

function spinner(paint, color) {
  const arc = svg(SPINNER).flex_none().w(STATUS_ICON).h(STATUS_ICON).text_color(color);
  return spinning(arc, MOTION.spinMs, { reduced: paint.reduceMotion });
}

function checkMark(paint) {
  return svg(CHECK).flex_none().w(STATUS_ICON).h(STATUS_ICON).text_color(paint.t.mint);
}

function lineList(text) {
  if (typeof text !== "string" || text === "") return [];
  return text.split("\n");
}

function sharedHead(before, after) {
  let count = 0;
  while (count < before.length && count < after.length && before[count] === after[count])
    count += 1;
  return count;
}

function sharedTail(before, after) {
  let count = 0;
  while (
    count < before.length &&
    count < after.length &&
    before[before.length - 1 - count] === after[after.length - 1 - count]
  )
    count += 1;
  return count;
}

export function diffCounts(before, after) {
  const old = lineList(before);
  const next = lineList(after);
  const head = sharedHead(old, next);
  const rest = [old.slice(head), next.slice(head)];
  const tail = sharedTail(rest[0], rest[1]);
  return { added: rest[1].length - tail, removed: rest[0].length - tail };
}

const COUNTS_BY_TOOL = {
  Edit: (input) => [diffCounts(input.old_string, input.new_string)],
  MultiEdit: (input) =>
    (input.edits ?? []).map((edit) => diffCounts(edit.old_string, edit.new_string)),
  Write: (input) => [{ added: lineList(input.content).length, removed: 0 }],
};

export function changeCounts(item) {
  if (!EDIT_TOOLS.has(item.name)) return null;
  const parts = COUNTS_BY_TOOL[item.name](item.input ?? {});
  const added = parts.reduce((sum, part) => sum + part.added, 0);
  const removed = parts.reduce((sum, part) => sum + part.removed, 0);
  if (added === 0 && removed === 0) return null;
  return { added, removed };
}

function frame(paint, fill) {
  return v_flex()
    .flex_none()
    .w_full()
    .overflow_hidden()
    .rounded(SIZES.radius.row)
    .border(1)
    .border_color(paint.t.hairline)
    .bg(fill);
}

function openLink(url, cx) {
  if (isWebUrl(url)) cx.open_url(url);
}

function selectOf(item, context, viewId) {
  return (selection, cx) =>
    context.handlers?.select?.({ id: item.id, view: viewId }, selection, cx);
}

function markdown(id, text, paint, color, onSelect) {
  const view = TextView.markdown(id, text).text_color(color);
  return view.selectable(true).on_selection_change(onSelect).on_link_click(openLink);
}

function prose(paint, children, color = paint.t.t1) {
  return inFont(v_flex(), paint.fonts.body)
    .flex_1()
    .min_w_0()
    .gap(BLOCK_GAP)
    .text_size(TYPE.body.text)
    .line_height(LINE)
    .text_color(color)
    .children(children);
}

function actionButton(paint, id, label, onClick) {
  return voice(paint, "body", TYPE.body.meta, paint.t.t3)
    .id(id)
    .flex_none()
    .h(18)
    .px(6)
    .flex()
    .items_center()
    .rounded(SIZES.radius.control)
    .cursor_pointer()
    .hover((state) => state.bg(paint.t.hover))
    .on_click((_event, cx) => {
      cx.stop_propagation();
      onClick(cx);
    })
    .child(label);
}

function copyButton(paint, context, id, text, label = LABELS.copy) {
  const shown = context.copied === id ? LABELS.copied : label;
  return actionButton(paint, `copy-${id}`, shown, (cx) => {
    cx.write_to_clipboard(text);
    context.handlers?.copied?.(id, cx);
  });
}

function actionsShown(item, context) {
  return context.hovered === item.id || context.copied === item.id;
}

function hoverable(el, item, context) {
  return el
    .id(`card-${item.id}`)
    .on_hover((hovered, cx) => context.handlers?.hover?.(item.id, hovered, cx));
}

function metaRow(paint, item, actions, shown, marks = {}) {
  return h_flex()
    .w_full()
    .h(META_HEIGHT)
    .items_center()
    .justify_end()
    .gap(4)
    .when(marks.inset !== undefined, (el) => el.pr(marks.inset))
    .when(shown, (el) => el.children(actions))
    .when(Boolean(marks.via), (el) =>
      el.child(
        voice(paint, "body", TYPE.body.meta, paint.t.t3).flex_none().child(LABELS.via(marks.via))
      )
    )
    .when(Boolean(marks.delivery), (el) => el.child(deliveryMark(paint, marks.delivery)))
    .child(voice(paint, "body", TYPE.body.meta, paint.t.t3).flex_none().child(clockText(item.at)))
    .when(Boolean(marks.icon), (el) => el.child(marks.icon));
}

function deliveryMark(paint, { label, ink }) {
  return voice(paint, "body", TYPE.body.meta, paint.t[ink]).flex_none().child(label);
}

function attachmentChip(paint, text) {
  return voice(paint, "mono", TYPE.mono.line, SPEECH.ink)
    .flex_none()
    .h(22)
    .px(8)
    .flex()
    .items_center()
    .rounded(SIZES.radius.skin)
    .bg(SPEECH.well)
    .child(text);
}

function attachmentTexts(item, pictured) {
  return (pictured ? [] : (item.images ?? [])).map((entry) =>
    [entry.name, formatBytes(entry.bytes)].filter(Boolean).join(" · ")
  );
}

function ownerBadge(paint, owner, mode) {
  const frame = div()
    .flex_none()
    .relative()
    .w(OWNER_ICON)
    .h(OWNER_ICON)
    .rounded(SIZES.radius.chip)
    .overflow_hidden()
    .bg(paint.t.raise2);
  if (owner === null)
    return frame
      .flex()
      .items_center()
      .justify_center()
      .child(glyph("person", PERSON_GLYPH, paint.t.t3));
  const framed = trainerPortrait(owner.id, mode);
  if (framed !== null) return frame.child(image(framed).w(OWNER_ICON).h(OWNER_ICON));
  return frame.child(
    image(spriteOf(owner.file))
      .absolute()
      .left(owner.left)
      .top(owner.top)
      .w(owner.width)
      .h(owner.height)
  );
}

function chipLine(paint, mark, text) {
  return h_flex()
    .w_full()
    .items_center()
    .gap(8)
    .child(attachmentChip(paint, mark))
    .when(Boolean(text), (el) =>
      el.child(voice(paint, "mono", TYPE.mono.tool, SPEECH.ink).flex_1().min_w_0().child(text))
    );
}

function commandPart(block, _index, _item, paint) {
  return chipLine(paint, `/${block.name}`, block.args);
}

function bashPart(block, _index, _item, paint) {
  return chipLine(paint, "!", block.text);
}

function taskPart(block, _index, _item, paint) {
  return h_flex()
    .w_full()
    .h(22)
    .items_center()
    .px(8)
    .rounded(SIZES.radius.skin)
    .bg(SPEECH.well)
    .child(
      voice(paint, "body", TYPE.body.meta, SPEECH.ink)
        .flex_1()
        .min_w_0()
        .truncate()
        .child(LABELS.taskDone(block.summary))
    );
}

function panelPart({ label, text, style, color, key }, paint, context) {
  return v_flex()
    .w_full()
    .gap(4)
    .px(8)
    .py(6)
    .rounded(SIZES.radius.skin)
    .bg(SPEECH.well)
    .child(
      voice(paint, "pixel", TYPE.pixel.card, SPEECH.muted)
        .h(BOX_LABEL_LINE)
        .line_height(`${BOX_LABEL_LINE}px`)
        .child(label)
    )
    .child(
      h_flex()
        .w_full()
        .child(
          textBlock(paint, context, key, text, color, {
            ...style,
            link: SPEECH.ink,
            more: showAllLabel,
          })
        )
    );
}

function pastePart(block, index, item, paint, context) {
  const style = looksLikeCode(block.text) ? MONO_STYLE : BOX_PROSE_STYLE;
  return panelPart(
    {
      label: LABELS.pasted,
      text: block.text,
      style,
      color: SPEECH.ink,
      key: `${item.id}:paste:${index}`,
    },
    paint,
    context
  );
}

function outputPart(block, index, item, paint, context) {
  const label = block.stream === "stderr" ? LABELS.error : LABELS.outputPanel;
  return panelPart(
    {
      label,
      text: block.text,
      style: MONO_STYLE,
      color: SPEECH.muted,
      key: `${item.id}:output:${index}`,
    },
    paint,
    context
  );
}

function textPart(block, index, item, paint, context) {
  const ink = speechFrameOf(paint, "mine")?.ink ?? SPEECH.ink;
  const id = `${item.id}:t${index}`;
  return div()
    .w_full()
    .min_w_0()
    .child(
      markdown(id, plainMarkdown(block.text), paint, ink, selectOf(item, context, id)).raw_html(
        false
      )
    );
}

const PART_BY_KIND = {
  text: textPart,
  paste: pastePart,
  command: commandPart,
  bash: bashPart,
  output: outputPart,
  task: taskPart,
};

function mediaOf(item, paint, context, { style, inset }) {
  const media = context.media ?? null;
  if (media === null) return null;
  return mediaGrid({
    item,
    media,
    paint,
    style,
    width: media.width - inset,
    focus: media.focus,
    open: media.open,
  });
}

function stripOf(item, paint, context, { style, inset, tiles = [], found = null }) {
  const media = context.media ?? null;
  if (media === null) return null;
  return fileStrip({
    item,
    paint,
    style,
    width: media.width - inset,
    files: context.files ?? null,
    found,
    tiles,
    openTile: (id, cx) => media.open(tiles, id, cx),
    expanded: isOpen(context, moreKey(item.id, "files")),
    toggle: (cx) => context.handlers?.toggle?.(moreKey(item.id, "files"), cx),
  });
}

function shownParts(parts, dropped) {
  if (dropped.length === 0) return parts;
  const keep = (block) => block.kind !== "text" || block.text !== "";
  const text = withoutCardLines(parts.text, dropped);
  const blocks = parts.blocks
    .map((block) =>
      block.kind === "text" ? { ...block, text: withoutCardLines(block.text, dropped) } : block
    )
    .filter(keep);
  return { ...parts, text, blocks };
}

function userBody(parts, item, paint, context) {
  if (parts.blocks.length === 0)
    return parts.text === "" ? [] : [textPart(parts, 0, item, paint, context)];
  return parts.blocks.map((block, index) =>
    PART_BY_KIND[block.kind](block, index, item, paint, context)
  );
}

function speechFrameOf(paint, kindId) {
  const id = paint.frames[kindId];
  if (id === CLASSIC || id === PLAIN) return null;
  return { id, ...frameOf(id, SPEECH_FAMILY) };
}

function framedMessage(skin, content) {
  return framedBox(div().relative().w_full().min_w_0(), {
    id: skin.id,
    family: SPEECH_FAMILY,
    color: skin.fill,
    pad: { x: FRAMED_PAD_X, y: FRAMED_PAD_Y },
  }).child(content);
}

function framedWidth(skin) {
  const room = frameInsets(skin.id, SPEECH_FAMILY);
  return room.left + room.right + 2 * FRAMED_PAD_X;
}

function userInset(skin) {
  if (skin === null) return 2 * (BOX_PAD_X + BUBBLE_BORDER);
  return framedWidth(skin);
}

function answerStripStyle(skin, paint) {
  if (skin === null) return panelStyle(paint);
  return BUBBLE_STYLE;
}

function answerInset(skin) {
  if (skin === null) return INDENT;
  return INDENT + framedWidth(skin);
}

function userBox(paint, children, tailed) {
  const skin = speechFrameOf(paint, "mine");
  if (skin !== null) {
    const content = inFont(v_flex(), paint.fonts.body)
      .relative()
      .w_full()
      .min_w_0()
      .gap(8)
      .text_size(TYPE.body.text)
      .line_height(LINE)
      .text_color(skin.ink)
      .children(children);
    return framedMessage(skin, content);
  }
  return div()
    .relative()
    .w_full()
    .min_w_0()
    .child(
      speechSkin(
        inFont(v_flex(), paint.fonts.body)
          .relative()
          .w_full()
          .min_w_0()
          .gap(8)
          .px(BOX_PAD_X)
          .py(BOX_PAD_Y)
          .text_size(TYPE.body.text)
          .line_height(LINE)
          .text_color(SPEECH.ink)
      ).children(children)
    )
    .when(tailed, (el) => el.child(speechTail({ below: true }, (tail) => tail.right(TAIL_RIGHT))));
}

function userCard(item, paint, context) {
  const parts = partsOf(item);
  const actions = [copyButton(paint, context, item.id, parts.text)];
  if (context.readOnly !== true) {
    actions.unshift(
      actionButton(paint, `reuse-${item.id}`, LABELS.reuse, (cx) =>
        context.handlers?.reuse?.(parts.text, cx, item.attached, item.id)
      )
    );
  }
  if (item.queued === true) {
    actions.unshift(
      actionButton(paint, `remove-${item.id}`, LABELS.remove, () =>
        context.handlers?.unqueue?.(item.id)
      )
    );
  }
  if (item.paused === true && item.first === true) {
    actions.unshift(
      actionButton(paint, `send-now-${item.id}`, LABELS.sendNow, () =>
        context.handlers?.sendNow?.(item.id)
      )
    );
  }
  const skin = speechFrameOf(paint, "mine");
  const pictures = context.media?.tilesOf(item) ?? null;
  const found = context.files?.cardsOf(item) ?? null;
  const strip = stripOf(item, paint, context, {
    style: BUBBLE_STYLE,
    inset: userInset(skin),
    tiles: pictures?.tiles,
    found,
  });
  const links = pictures === null ? null : linkRows(pictures.links, { paint, style: BUBBLE_STYLE });
  const attachments = [
    ...attachmentTexts(item, pictures !== null),
    ...(item.attached ?? []).map((path) => path.split("/").at(-1)),
  ];
  const mine = parts.via === null && context.owner !== undefined;
  const tailed = mine && skin === null;
  const marks = {
    via: parts.via,
    delivery: deliveryOf(item, context.awaitsEcho?.(item) === true),
    icon: mine
      ? ownerBadge(paint, context.owner, context.look?.mode ?? chromeOf()?.mode ?? "dark")
      : null,
  };
  const body = userBody(shownParts(parts, found?.dropped ?? []), item, paint, context);
  if (links !== null) body.unshift(links);
  if (strip !== null) body.unshift(strip);
  if (attachments.length > 0)
    body.push(
      h_flex()
        .flex_wrap()
        .gap(6)
        .children(attachments.map((text) => attachmentChip(paint, text)))
    );
  return hoverable(v_flex(), item, context)
    .flex_none()
    .w_full()
    .gap(4)
    .when(tailed, (el) => el.gap(TAIL_GAP))
    .child(
      metaRow(paint, item, actions, actionsShown(item, context), { ...marks, inset: META_INSET })
    )
    .child(userBox(paint, body, tailed));
}

function replyBlock(item, context, paint, { id, text, ink }) {
  return markdown(id, text, paint, ink, selectOf(item, context, id));
}

function streamBlocks(item, paint, context, ink) {
  const { frozen, tail } = splitStreaming(item.md ?? "");
  const blocks = frozen.map((text, index) =>
    replyBlock(item, context, paint, { id: `${item.id}:f${index}`, text, ink })
  );
  if (tail === "") return blocks;
  return [...blocks, replyBlock(item, context, paint, { id: `${item.id}:tail`, text: tail, ink })];
}

function textBlocks(item, paint, context, ink) {
  if (item.open === true) return streamBlocks(item, paint, context, ink);
  if (!item.md) return [];
  return [replyBlock(item, context, paint, { id: item.id, text: item.md, ink })];
}

function textCard(item, paint, context) {
  const actions = [];
  if (item.open !== true) actions.push(copyButton(paint, context, item.id, item.md ?? ""));
  const skin = speechFrameOf(paint, "answer");
  const ink = skin?.ink ?? paint.t.t1;
  const grid = mediaOf(item, paint, context, {
    style: answerStripStyle(skin, paint),
    inset: answerInset(skin),
  });
  const strip =
    item.open === true
      ? null
      : stripOf(item, paint, context, {
          style: answerStripStyle(skin, paint),
          inset: answerInset(skin),
          found: context.files?.cardsOf(item) ?? null,
        });
  const blocks = [grid, ...textBlocks(item, paint, context, ink), strip].filter(
    (block) => block !== null
  );
  const body = prose(paint, blocks, ink);
  const shown = skin === null ? body : framedMessage(skin, body).flex_1().min_w_0();
  return hoverable(v_flex(), item, context)
    .flex_none()
    .w_full()
    .gap(2)
    .child(metaRow(paint, item, actions, actionsShown(item, context)))
    .child(
      h_flex()
        .w_full()
        .items_start()
        .child(avatar(paint, item.open === true, context.mascot))
        .child(shown)
    );
}

function thinkingCard(item, paint) {
  const seconds = Math.max(1, Math.round((item.ms ?? 0) / 1000));
  const live = item.live === true;
  const label = live ? `${LABELS.thinking}…` : LABELS.thought(seconds);
  return h_flex()
    .flex_none()
    .w_full()
    .items_center()
    .gap(8)
    .pl(INDENT)
    .pr(ROW_PAD)
    .h(TOOL_ROW)
    .child(chevron(paint, false))
    .child(
      voice(paint, "body", TOOL_NAME, paint.t.t3)
        .when(live, (el) => pulsing(el, PULSE, { reduced: paint.reduceMotion }))
        .child(label)
    );
}

function chevron(paint, open) {
  const slot = div().flex_none().w(ROW_PAD).h(ROW_PAD).flex().items_center().justify_center();
  if (open) return slot.child(glyph("cursor-down", [12, 8], paint.t.t3));
  return slot.child(glyph("cursor-right", [8, 12], paint.t.t3));
}

function countsView(paint, counts) {
  return h_flex()
    .flex_none()
    .gap(6)
    .when(counts.added > 0, (el) =>
      el.child(voice(paint, "mono", TYPE.mono.line, paint.t.mint).child(`+${counts.added}`))
    )
    .when(counts.removed > 0, (el) =>
      el.child(voice(paint, "mono", TYPE.mono.line, paint.t.red).child(`\u2212${counts.removed}`))
    );
}

function runningStatus(item, paint) {
  const wheel = spinner(paint, paint.t.amber);
  if (!finite(item.elapsedMs) || item.elapsedMs < 1000) return wheel;
  const elapsed = voice(paint, "mono", TYPE.mono.line, paint.t.t3)
    .flex_none()
    .child(formatDuration(item.elapsedMs));
  return h_flex().flex_none().items_center().gap(8).child(elapsed).child(wheel);
}

function toolStatus(item, paint) {
  if (item.running === true) return runningStatus(item, paint);
  if (item.error === true)
    return voice(paint, "mono", TYPE.mono.line, paint.t.red).flex_none().child(LABELS.failed);
  const counts = changeCounts(item);
  if (counts === null) return checkMark(paint);
  return h_flex()
    .flex_none()
    .items_center()
    .gap(8)
    .child(countsView(paint, counts))
    .child(checkMark(paint));
}

function headerRow() {
  return h_flex().w_full().items_center().gap(8).px(ROW_PAD).py(8);
}

const showMoreLabel = (hidden) => LABELS.showMore(hidden);
const showAllLabel = (_hidden, total) => LABELS.showAll(total);
const MONO_STYLE = { family: "mono", size: TYPE.mono.tool, line: 1.5, more: showMoreLabel };

function textBlock(paint, context, key, text, color, style = MONO_STYLE) {
  const { shown, hidden, total } = previewLines(text, isOpen(context, key));
  const label = hidden > 0 ? style.more(hidden, total) : LABELS.showFewer;
  return v_flex()
    .flex_1()
    .min_w_0()
    .gap(4)
    .child(voice(paint, style.family, style.size, color).line_height(style.line).child(shown))
    .when(total > PREVIEW_LINES, (el) =>
      el.child(
        voice(paint, "body", 12, style.link ?? paint.t.cyan)
          .when(style.link !== undefined, (link) => link.font_semibold())
          .id(`more-${key}`)
          .cursor_pointer()
          .on_click((_event, cx) => context.handlers?.toggle?.(key, cx))
          .child(label)
      )
    );
}

function ioRow(paint, context, key, label, text, color) {
  return h_flex()
    .w_full()
    .items_start()
    .gap(ROW_PAD)
    .child(voice(paint, "mono", TYPE.mono.chip, paint.t.t3).flex_none().w(LABEL_WIDTH).child(label))
    .child(textBlock(paint, context, key, text, color));
}

function outputOf(item) {
  if (!item.output && item.running === true) return { text: LABELS.running, color: "t3" };
  if (!item.output) return { text: LABELS.noOutput, color: "t3" };
  if (item.error === true) return { text: item.output, color: "red" };
  return { text: item.output, color: "t2" };
}

function toolBody(item, paint, context) {
  const output = outputOf(item);
  return v_flex()
    .w_full()
    .gap(6)
    .px(ROW_PAD)
    .pb(10)
    .child(
      ioRow(paint, context, moreKey(item.id, "input"), LABELS.input, inputText(item), paint.t.t1)
    )
    .child(
      ioRow(
        paint,
        context,
        moreKey(item.id, "output"),
        LABELS.output,
        output.text,
        paint.t[output.color]
      )
    )
    .when(item.cut === true, (el) =>
      el.child(voice(paint, "body", 12, paint.t.t3).child(LABELS.cut))
    )
    .when(Boolean(item.output), (el) =>
      el.child(
        h_flex()
          .w_full()
          .justify_end()
          .child(copyButton(paint, context, item.id, item.output, LABELS.copyOutput))
      )
    );
}

function toolRow(paint, context, id) {
  return h_flex()
    .id(`toggle-${id}`)
    .w_full()
    .h(TOOL_ROW)
    .items_center()
    .gap(8)
    .px(ROW_PAD)
    .cursor_pointer()
    .hover((state) => state.bg(paint.t.hover))
    .on_click((_event, cx) => context.handlers?.toggle?.(id, cx));
}

function indentedBox(paint, fill, children) {
  return v_flex()
    .flex_none()
    .w_full()
    .pl(INDENT)
    .child(
      v_flex().w_full().overflow_hidden().rounded(SIZES.radius.row).bg(fill).children(children)
    );
}

function bareSummary(item) {
  if (!Object.hasOwn(BARE_SUMMARY_TOOLS, item.name)) return "";
  return textOr(INPUT_BY_TOOL[item.name](item.input ?? {})).split("\n")[0];
}

function summaryOf(item, context) {
  if (item.name === "Bash" && typeof item.input?.command === "string")
    return commandView(item.input.command, context.paths);
  if (item.name === "run_command" && typeof item.input?.CommandLine === "string")
    return commandView(item.input.CommandLine, context.paths);
  return { text: shortLine(item.summary || bareSummary(item), context.paths), more: 0 };
}

export function moreChip(paint, more) {
  if (more === 0) return null;
  return voice(paint, "mono", TYPE.mono.chip, paint.t.t2)
    .flex_none()
    .px(4)
    .rounded(SIZES.radius.hint)
    .bg(paint.t.raise2)
    .child(LABELS.moreLines(more));
}

function plainToolCard(item, paint, context) {
  const open = isOpen(context, item.id);
  const summary = summaryOf(item, context);
  const header = toolRow(paint, context, item.id)
    .child(chevron(paint, open))
    .child(voice(paint, "body", TOOL_NAME, paint.t.t2).flex_none().font_medium().child(item.name))
    .child(
      voice(paint, "mono", TYPE.mono.tool, paint.t.t1)
        .flex_1()
        .min_w_0()
        .truncate()
        .child(summary.text)
    )
    .when(summary.more > 0, (el) => el.child(moreChip(paint, summary.more)))
    .child(toolStatus(item, paint));
  const grid = mediaOf(item, paint, context, {
    style: panelStyle(paint),
    inset: INDENT + 2 * ROW_PAD,
  });
  const strip = stripOf(item, paint, context, {
    style: panelStyle(paint),
    inset: INDENT + 2 * ROW_PAD,
    found: context.files?.cardsOf(item) ?? null,
  });
  const pictures = [grid, strip]
    .filter((part) => part !== null)
    .map((part) => v_flex().w_full().px(ROW_PAD).pb(10).child(part));
  return indentedBox(paint, paint.t.raise, [
    header,
    ...pictures,
    ...(open ? [toolBody(item, paint, context)] : []),
  ]);
}

function bashCard(item, paint, context) {
  const key = moreKey(item.id, "output");
  const failed = item.error === true;
  const summary = summaryOf(item, context);
  const exit = voice(paint, "small", TYPE.small.hint, failed ? paint.t.red : paint.t.mint)
    .flex_none()
    .child(failed ? LABELS.failed.toUpperCase() : LABELS.exit(0).toUpperCase());
  const header = h_flex()
    .w_full()
    .items_center()
    .gap(8)
    .px(ROW_PAD)
    .h(26)
    .border_b(1)
    .border_color(paint.t.hairline)
    .child(voice(paint, "pixel", TYPE.pixel.card, paint.t.t3).flex_none().child("Bash"))
    .child(
      voice(paint, "mono", SHELL_TEXT, paint.t.t2).flex_1().min_w_0().truncate().child(summary.text)
    )
    .when(summary.more > 0, (el) => el.child(moreChip(paint, summary.more)))
    .child(copyButton(paint, context, item.id, item.output))
    .child(exit);
  const color = failed ? paint.t.red : paint.t.t2;
  const body = div()
    .px(ROW_PAD)
    .py(8)
    .child(textBlock(paint, context, key, item.output, color));
  return v_flex()
    .flex_none()
    .w_full()
    .pl(INDENT)
    .child(
      v_flex()
        .w_full()
        .overflow_hidden()
        .rounded(SIZES.radius.row)
        .border(1)
        .border_color(paint.t.hairline)
        .bg(paint.t.well)
        .child(header)
        .child(body)
    );
}

function toolCard(item, paint, context) {
  if (item.name === "Bash" && item.running !== true && Boolean(item.output))
    return bashCard(item, paint, context);
  return plainToolCard(item, paint, context);
}

function agentCard(item, paint, context) {
  const open = context.handlers?.openAgent;
  const running = item.running === true;
  const dotColor = running ? paint.t.amber : paint.t.blue;
  const title = h_flex()
    .gap(8)
    .items_center()
    .child(
      voice(paint, "pixel", TYPE.pixel.card, paint.t.t3)
        .flex_none()
        .child(String(item.kind ?? "").toUpperCase())
    )
    .child(
      voice(paint, "body", 13, paint.t.t1)
        .flex_1()
        .min_w_0()
        .truncate()
        .child(item.description ?? "")
    );
  const text = v_flex()
    .flex_1()
    .min_w_0()
    .gap(2)
    .child(title)
    .when(Boolean(item.last), (el) =>
      el.child(voice(paint, "body", 12, paint.t.t3).truncate().child(item.last))
    );
  return frame(paint, paint.t.raise)
    .id(`agent-${item.id}`)
    .when(Boolean(open), (el) =>
      el
        .cursor_pointer()
        .hover((state) => state.bg(paint.t.hover))
        .on_click((_event, cx) => open(item, cx))
    )
    .child(
      h_flex()
        .w_full()
        .items_center()
        .gap(10)
        .px(ROW_PAD)
        .py(8)
        .child(dot(paint, dotColor, running))
        .child(text)
        .when(Boolean(open), (el) => el.child(glyph("cursor-right", [8, 12], paint.t.t3)))
    );
}

function shellStatus(item, paint) {
  if (item.running === true) return dot(paint, paint.t.amber, true);
  if (finite(item.code) && item.code !== 0)
    return voice(paint, "mono", TYPE.mono.line, paint.t.red)
      .flex_none()
      .child(LABELS.exit(item.code));
  return div();
}

function shellStream(paint, context, item, slot, color) {
  const text = item[STREAM_FIELD[slot]];
  if (!text) return div();
  return div()
    .px(ROW_PAD)
    .pb(8)
    .child(textBlock(paint, context, moreKey(item.id, slot), text, color));
}

function shellCard(item, paint, context) {
  const combined = [item.stdout, item.stderr].filter(Boolean).join("\n");
  const header = headerRow()
    .child(
      voice(paint, "mono", TYPE.mono.tool, paint.t.amber).flex_none().font_weight(600).child("!")
    )
    .child(
      voice(paint, "mono", TYPE.mono.tool, paint.t.t1)
        .flex_1()
        .min_w_0()
        .child(item.command ?? "")
    )
    .child(shellStatus(item, paint))
    .when(combined !== "" && item.running !== true, (el) =>
      el.child(copyButton(paint, context, item.id, combined))
    );
  return frame(paint, paint.t.well)
    .child(header)
    .child(shellStream(paint, context, item, "output", paint.t.t2))
    .child(shellStream(paint, context, item, "error", paint.t.red))
    .when(item.cut === true, (el) =>
      el.child(voice(paint, "body", 12, paint.t.t3).px(ROW_PAD).pb(8).child(LABELS.cut))
    );
}

function commandCard(item, paint, context) {
  const output = item.output ?? "";
  const header = headerRow()
    .child(
      voice(paint, "mono", TYPE.mono.tool, paint.t.t1)
        .flex_none()
        .font_weight(600)
        .child(`/${item.name}`)
    )
    .child(
      voice(paint, "mono", TYPE.mono.tool, paint.t.t3)
        .flex_1()
        .min_w_0()
        .truncate()
        .child(item.args ?? "")
    )
    .when(output !== "", (el) => el.child(copyButton(paint, context, item.id, output)));
  const body = inFont(div(), paint.fonts.body)
    .px(ROW_PAD)
    .pb(10)
    .text_size(TYPE.body.text)
    .line_height(LINE)
    .text_color(paint.t.t1)
    .child(markdown(item.id, output, paint, paint.t.t1, selectOf(item, context, item.id)));
  return frame(paint, paint.t.raise)
    .child(header)
    .when(output !== "", (el) => el.child(body));
}

function divider(paint, label) {
  const line = () => div().flex_1().h(1).bg(paint.t.hairline);
  return h_flex()
    .flex_none()
    .w_full()
    .items_center()
    .gap(10)
    .child(line())
    .child(voice(paint, "body", TYPE.body.meta, paint.t.t3).flex_none().child(label))
    .child(line());
}

function compactCard(item, paint) {
  if (!finite(item.pre) || !finite(item.post)) return divider(paint, LABELS.compacted);
  return divider(paint, LABELS.compactedBy(formatTokens(item.pre), formatTokens(item.post)));
}

function resetCard(_item, paint) {
  return divider(paint, LABELS.reset);
}

function dequeueButton(paint, context, item) {
  return div()
    .id(`dequeue-${item.id}`)
    .flex_none()
    .w(20)
    .h(20)
    .flex()
    .items_center()
    .justify_center()
    .rounded(SIZES.radius.control)
    .cursor_pointer()
    .hover((state) => state.bg(paint.t.hover))
    .on_click((_event, cx) => context.handlers?.dequeue?.(item.id, cx))
    .child(glyph("cross", [12, 12], paint.t.t2));
}

function queuedCard(item, paint, context) {
  return frame(paint, paint.t.raise).child(
    h_flex()
      .w_full()
      .items_start()
      .gap(10)
      .px(ROW_PAD)
      .py(8)
      .child(voice(paint, "pixel", TYPE.pixel.card, paint.t.amber).flex_none().child(LABELS.queued))
      .child(
        voice(paint, "body", 13, paint.t.t2)
          .flex_1()
          .min_w_0()
          .child(item.text ?? "")
      )
      .when(context.readOnly !== true, (el) => el.child(dequeueButton(paint, context, item)))
  );
}

function errorLabel(kind) {
  const words = String(kind ?? "")
    .replace(/^error_?/, "")
    .replace(/_/g, " ")
    .trim();
  if (words === "") return LABELS.error;
  return `${LABELS.error} · ${words.toUpperCase()}`;
}

function errorCard(item, paint) {
  return v_flex()
    .flex_none()
    .w_full()
    .gap(4)
    .px(ROW_PAD)
    .py(8)
    .rounded(SIZES.radius.row)
    .bg(paint.t.raise)
    .border_l(3)
    .border_color(paint.t.red)
    .child(voice(paint, "pixel", TYPE.pixel.card, paint.t.red).child(errorLabel(item.kind)))
    .child(
      voice(paint, "body", 13, paint.t.t1)
        .line_height(LINE)
        .child(item.text ?? "")
    );
}

export const CARD_BY_TYPE = Object.freeze({
  user: userCard,
  text: textCard,
  thinking: thinkingCard,
  tool: toolCard,
  agent: agentCard,
  shell: shellCard,
  command: commandCard,
  compact: compactCard,
  reset: resetCard,
  queued: queuedCard,
  error: errorCard,
});

export function renderItem(item, context = {}) {
  const paint = paintOf(context.look);
  if (!paint || !item) return div();
  const build = CARD_BY_TYPE[item.type];
  if (!build) return div();
  return withCardMenu(build(item, paint, context), item, context);
}

function elapsedText(working, context) {
  if (!finite(working.since)) return "";
  return formatDuration(Math.max(0, (context.now ?? Date.now()) - working.since));
}

function workingNotes(working) {
  const tokens = finite(working.tokens) ? working.tokens : working.tokens?.total;
  const notes = [];
  if (finite(tokens) && tokens > 0) notes.push(LABELS.tokens(formatTokens(tokens)));
  if (finite(working.shells) && working.shells > 0) notes.push(LABELS.shells(working.shells));
  return notes;
}

function walkMark(paint, walker, mascot) {
  const [slotWidth, slotHeight] = SIZES.mascotSlot;
  const slot = div().relative().flex_none().w(slotWidth).h(slotHeight);
  if (paint.reduceMotion) {
    const {
      path,
      size: [width, height],
    } = mascotPicture(mascot, "small");
    const left = Math.floor((slotWidth - width) / 2);
    return slot.child(image(path).absolute().left(left).top(0).w(width).h(height));
  }
  return slot.child(walker ?? mascotWalk(mascot));
}

export function walkOverhang(mascot, reduceMotion) {
  if (reduceMotion) return 0;
  const above = (WORKING_HEIGHT - SIZES.mascotSlot[1]) / 2;
  const rise = mascotArt(mascot).walk.frame[1] - SIZES.mascotSlot[1];
  return Math.max(0, Math.ceil(rise - above));
}

function keyChip(paint, label) {
  return voice(paint, "mono", TYPE.mono.chip, paint.t.t2)
    .flex_none()
    .h(SIZES.hintChip)
    .min_w(SIZES.hintChip)
    .px(5)
    .flex()
    .items_center()
    .justify_center()
    .rounded(SIZES.radius.hint)
    .bg(paint.t.raise2)
    .child(label);
}

export function renderWorking(working, context = {}) {
  const paint = paintOf(context.look);
  if (!paint || !working) return div();
  const detail = [elapsedText(working, context), working.tool, ...workingNotes(working)]
    .filter(Boolean)
    .join(" \u00b7 ");
  return h_flex()
    .flex_none()
    .w_full()
    .h(WORKING_HEIGHT)
    .items_center()
    .gap(8)
    .child(walkMark(paint, context.walker, context.mascot))
    .child(
      voice(paint, "pixel", TYPE.pixel.card, paint.t.krab)
        .flex_none()
        .child(working.verb ?? LABELS.working)
    )
    .child(
      voice(paint, "mono", TYPE.mono.line, paint.t.t3)
        .flex_1()
        .min_w_0()
        .truncate()
        .child(detail === "" ? "" : `\u00b7 ${detail}`)
    )
    .when(context.stoppable !== false, (el) =>
      el
        .child(keyChip(paint, "esc"))
        .child(voice(paint, "pixel", TYPE.pixel.footer, paint.t.t3).flex_none().child(LABELS.stop))
    );
}
