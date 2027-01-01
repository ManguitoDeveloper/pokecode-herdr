import { View, div, image } from "gpui-kit";
import { ScrollHandle, h_flex, v_flex } from "gpui-base";
import { home, run } from "herdr";
import { footerHints, glyph, paintOf } from "../../../shared/ui/bands.js";
import { EMPTY_CHAT } from "../../../shared/store/chat-state.js";
import {
  assignmentsOf,
  commandView,
  expandVariable,
  oneLine,
  pathParts,
  shortPath,
  tipText,
} from "../utils/display-text.js";
import { hintsFor } from "../../../shared/utils/hints.js";
import { DEFAULT_ID, harnessOfRecord, mascotIdOf } from "../../../shared/lib/harness/harness.js";
import { offersReader, unreadableText } from "../utils/harness.js";
import { PORTRAIT_SIZE, portraitTiles } from "../../../shared/lib/roster/portraits/portraits.js";
import {
  artTile,
  centered,
  framedPortrait,
  portraitSkin,
} from "../../../shared/ui/frames/components/portrait-frame.js";
import { createTailFollow } from "../../../shared/store/tail-store.js";
import { MOTION, SIZES, TYPE, chromeOf } from "../../../shared/theme/tokens.js";
import { textOf } from "../../../shared/ui/text.js";
import { framing, pulsing, recordMotion } from "../../../shared/ui/pulse.js";
import { AGENT_PAGE } from "../chat.constants.js";
import { moreChip, previewLines, renderItem } from "./cards.js";

export const TAIL_TURNS = 40;

export const LABELS = Object.freeze({
  doing: "What it's doing",
  commands: "Commands",
  files: "Files",
  earlier: "Load earlier",
  latest: "Latest",
  goToTab: "Go to tab",
  copy: "Copy",
  copied: "Copied",
  with: "with",
  hiddenLines: (count) => `${count} more ${count === 1 ? "line" : "lines"}, Copy has them all`,
});

export const MESSAGES = Object.freeze({
  noTranscript: "No transcript yet",
  afterReply: "It appears after this session's next reply",
  unavailable: "Can't open this transcript",
  unreadable: "The chat engine could not read it",
  loading: "Loading transcript…",
  empty: "Nothing said yet",
  waiting: "Waiting for the first step",
});

export const FAILURES = Object.freeze({
  link_down: "The chat engine is not connected",
  timeout: "The chat engine did not answer",
  path: "That transcript is outside the Claude folder",
  no_chat: "That chat is gone",
});

const OPS = Object.freeze({
  write: { letter: "W", token: "mint" },
  edit: { letter: "E", token: "amber" },
  delete: { letter: "D", token: "red" },
  move: { letter: "M", token: "cyan" },
});

const UNKNOWN_OP = Object.freeze({ letter: "?", token: "t3" });
const STATUS_TOKEN = Object.freeze({
  working: "amber",
  blocked: "red",
  error: "red",
  done: "mint",
  idle: "t3",
});
const NOTICE_TOKEN = Object.freeze({ error: "red", warn: "amber", warning: "amber" });
const KIND_BY_EXTENSION = Object.freeze({
  md: "markdown",
  mdx: "markdown",
  markdown: "markdown",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  svg: "image",
  bmp: "image",
  heic: "image",
  avif: "image",
  ico: "image",
});

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const SPIN_MS = 90;
const COPIED_MS = 1500;
const DOT = 8;
const PAGE_PAD = 12;
const CARD_PAD = 12;
const STEP_SIZE = 13;
const STEP_LINE = 20 / STEP_SIZE;
const ROW = 26;
const LIST_ROWS = 5;
const OP_COLUMN = 14;
const FIT = 36;
const MOVE_PATH = 28;
const IDENTITY_GAP = 12;
const NAME_SIZE = 13;
const CHIP = 24;
const BUTTON = 26;
/** @type {[number, number]} */
const CHECK = [12, 9];
/** @type {[number, number]} */
const CROSS = [10, 10];
/** @type {{ open: [string, [number, number]], closed: [string, [number, number]] }} */
const CHEVRON = { open: ["cursor-down", [12, 8]], closed: ["cursor-right", [8, 12]] };
const ARROW_SLOT = 12;

/** @type {(...args: any[]) => any} */
const noop = () => {};

const text = (paint, voice, size, color, content) =>
  textOf(paint.fonts, voice, size, color, content);

const harnessIdOf = (agent) => agent?.harness ?? agent?.helper?.harness ?? DEFAULT_ID;

export function tailArgs(agent, link) {
  if (!agent?.transcript) return null;
  const harness = harnessIdOf(agent);
  if (!offersReader(link, harness)) return null;
  return {
    key: agent.key,
    path: agent.transcript,
    kind: agent.kind,
    cwd: agent.cwd,
    turns: TAIL_TURNS,
    ...(harness === DEFAULT_ID ? {} : { harness }),
  };
}

export function sameTail(a, b) {
  if (a === null || b === null) return a === b;
  return a.key === b.key && (a.transcript ?? null) === (b.transcript ?? null);
}

export function kindOf(path) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "code";
  const extension = name.slice(dot + 1).toLowerCase();
  if (Object.hasOwn(KIND_BY_EXTENSION, extension)) return KIND_BY_EXTENSION[extension];
  return "code";
}

export function fileLabel(file, where = {}) {
  if (file.op === "move" && file.to)
    return `${shortPath(file.path, where, MOVE_PATH)} → ${shortPath(file.to, where, MOVE_PATH)}`;
  return shortPath(file.path, where);
}

export function fileTarget(file) {
  if (file.op === "delete") return { path: file.path, kind: "diff" };
  let path = file.path;
  if (file.op === "move" && file.to) path = file.to;
  return { path, kind: kindOf(path) };
}

export function elapsedText(since, now) {
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function failureText(error, agent) {
  const code = error?.code;
  const { id, name } = harnessOfRecord({ harness: harnessIdOf(agent) });
  if (code === "path" && id !== DEFAULT_ID) return `That transcript is outside the ${name} folder`;
  if (typeof code === "string" && Object.hasOwn(FAILURES, code)) return FAILURES[code];
  return MESSAGES.unreadable;
}

function rowCount(entry) {
  if (entry.more) return entry.items.length + 1;
  return entry.items.length;
}

function opOf(op) {
  if (Object.hasOwn(OPS, op)) return OPS[op];
  return UNKNOWN_OP;
}

function isTerminalLead(agent) {
  return agent.kind === "lead" && Boolean(agent.terminal);
}

function metaLine(agent) {
  let kind = agent.kind;
  if (agent.kind === "helper" && agent.lead) kind = `helper of ${agent.lead}`;
  return [agent.status, kind].filter(Boolean).join(" · ");
}

function namesLine(pair) {
  const species = pair?.species?.name ?? null;
  const trainer = pair?.trainer?.name ?? null;
  if (species !== null && trainer !== null) return `${species} ${LABELS.with} ${trainer}`;
  return species ?? trainer ?? "";
}

function modeOf(look) {
  return look?.mode ?? chromeOf()?.mode ?? "dark";
}

function homeOf() {
  const path = home();
  if (typeof path === "string") return path;
  return null;
}

function whereOf(agent) {
  return { cwd: agent.cwd, home: homeOf() };
}

function statusDot(agent, paint) {
  let token = "t3";
  if (Object.hasOwn(STATUS_TOKEN, agent.status)) token = STATUS_TOKEN[agent.status];
  const [from, to] = MOTION.pulseRange;
  return div()
    .flex_none()
    .w(DOT)
    .h(DOT)
    .rounded(DOT / 2)
    .bg(paint.t[token])
    .when(agent.status === "working", (el) =>
      pulsing(el, { from, to, period: MOTION.pulseMs }, { reduced: paint.reduceMotion })
    );
}

function fallbackImage(art) {
  const [width, height] = art.size;
  const scale = Math.min(1, FIT / width, FIT / height);
  return image(art.file)
    .flex_none()
    .w(Math.round(width * scale))
    .h(Math.round(height * scale));
}

function fallbackTile(paint, art) {
  return centered(fallbackImage(art), PORTRAIT_SIZE)
    .rounded(SIZES.radius.hint)
    .border(1)
    .border_color(paint.t.hairline)
    .bg(paint.t.well);
}

function framedArt(tile) {
  if (tile.bare !== null) return artTile(tile.bare, PORTRAIT_SIZE);
  return centered(fallbackImage(tile.fallback), PORTRAIT_SIZE);
}

function portraitTile(paint, tile) {
  const skin = portraitSkin(paint.frames);
  if (skin !== null) return framedPortrait(skin, framedArt(tile), paint);
  if (tile.framed !== null) return artTile(tile.framed, PORTRAIT_SIZE);
  return fallbackTile(paint, tile.fallback);
}

function identityRow(agent, paint, look) {
  const names = namesLine(agent.pair);
  return h_flex()
    .w_full()
    .flex_none()
    .items_center()
    .gap(IDENTITY_GAP)
    .children(
      portraitTiles(agent.pair ?? null, modeOf(look)).map((tile) => portraitTile(paint, tile))
    )
    .child(
      v_flex()
        .flex_1()
        .min_w_0()
        .gap(2)
        .child(
          h_flex()
            .items_center()
            .gap(SIZES.space[1])
            .child(statusDot(agent, paint))
            .child(
              text(paint, "body", NAME_SIZE, paint.t.t1, metaLine(agent))
                .flex_1()
                .min_w_0()
                .truncate()
            )
        )
        .when(names !== "", (el) =>
          el.child(text(paint, "body", TYPE.body.meta, paint.t.t3, names).truncate())
        )
    );
}

function runningChip(paint, running, now, where) {
  const spinner = text(paint, "mono", TYPE.mono.tool, paint.t.amber, "…").flex_none();
  const summary = commandView(running.summary, where).text;
  return h_flex()
    .items_center()
    .gap(SIZES.space[1])
    .h(CHIP)
    .px(SIZES.space[1])
    .rounded(SIZES.radius.chip)
    .bg(paint.t.raise2)
    .child(framing(spinner, SPINNER, SPIN_MS, { reduced: paint.reduceMotion }))
    .child(
      text(paint, "mono", TYPE.mono.tool, paint.t.t1, `${running.tool} · ${summary}`)
        .flex_1()
        .min_w_0()
        .truncate()
    )
    .child(
      text(paint, "mono", TYPE.mono.line, paint.t.t3, elapsedText(running.since, now)).flex_none()
    );
}

function chevron(open, paint) {
  let which = CHEVRON.closed;
  if (open) which = CHEVRON.open;
  return glyph(which[0], which[1], paint.t.t3);
}

function sectionHeader(paint, id, label, count, open, handlers) {
  return h_flex()
    .id(`agent-${id}-toggle`)
    .h(ROW)
    .flex_none()
    .items_center()
    .gap(SIZES.space[1])
    .cursor_pointer()
    .on_click((_event, cx) => handlers.toggle(id, cx))
    .child(h_flex().w(ARROW_SLOT).flex_none().justify_center().child(chevron(open, paint)))
    .child(text(paint, "pixel", TYPE.pixel.card, paint.t.t2, `${label} (${count})`));
}

function listOf(id, rows) {
  return v_flex()
    .id(id)
    .w_full()
    .flex_none()
    .max_h(ROW * LIST_ROWS)
    .overflow_y_scrollbar()
    .children(rows);
}

function commandMark(paint, command, running) {
  const slot = h_flex().w(OP_COLUMN).flex_none().items_center().justify_center();
  if (running?.tool === "Bash" && command.at === running.since)
    return slot.child(text(paint, "mono", TYPE.mono.line, paint.t.t3, "…"));
  if (command.ok) return slot.child(glyph("check", CHECK, paint.t.mint));
  return slot.child(glyph("cross", CROSS, paint.t.red));
}

function copyChip(paint, id, command, ctx) {
  let label = LABELS.copy;
  if (ctx.copied === id) label = LABELS.copied;
  return h_flex()
    .id(`agent-copy-${id}`)
    .flex_none()
    .h(CHIP - 6)
    .px(SIZES.space[1])
    .items_center()
    .rounded(SIZES.radius.hint)
    .cursor_pointer()
    .hover((style) => style.bg(paint.t.hover))
    .on_click((_event, cx) => {
      cx.write_to_clipboard(command);
      ctx.handlers.cards.copied(id, cx);
    })
    .child(text(paint, "body", TYPE.body.meta, paint.t.t3, label).whitespace_nowrap());
}

function commandDetail(paint, command, ctx) {
  const { shown, hidden } = previewLines(command.command, false);
  return v_flex()
    .w_full()
    .flex_none()
    .gap(SIZES.space[0])
    .pl(OP_COLUMN + SIZES.space[1])
    .pb(SIZES.space[1])
    .child(
      text(paint, "mono", TYPE.mono.tool, paint.t.t2, shown).line_height(1.5).overflow_hidden()
    )
    .when(hidden > 0, (el) =>
      el.child(text(paint, "body", TYPE.body.meta, paint.t.t3, LABELS.hiddenLines(hidden)))
    )
    .child(
      h_flex()
        .justify_end()
        .child(copyChip(paint, `cmd:${command.id}`, command.command, ctx))
    );
}

function commandRow(paint, command, running, ctx) {
  const view = commandView(command.command, ctx.where);
  const key = `cmd:${command.id}`;
  const open = ctx.expanded.has(key);
  const head = h_flex()
    .id(`agent-command-${command.id}`)
    .h(ROW)
    .flex_none()
    .items_center()
    .gap(SIZES.space[1])
    .rounded(SIZES.radius.chip)
    .cursor_pointer()
    .hover((style) => style.bg(paint.t.hover))
    .tooltip(tipText(command.command))
    .on_click((_event, cx) => ctx.handlers.cards.toggle(key, cx))
    .child(commandMark(paint, command, running))
    .child(
      text(paint, "mono", TYPE.mono.tool, paint.t.t2, view.text)
        .flex_1()
        .min_w_0()
        .truncate()
        .whitespace_nowrap()
    )
    .when(view.more > 0, (el) => el.child(moreChip(paint, view.more)));
  if (!open) return head;
  return v_flex()
    .w_full()
    .flex_none()
    .child(head)
    .child(commandDetail(paint, command, ctx));
}

function fileName(paint, file, label) {
  if (file.op === "move" && file.to)
    return text(paint, "mono", TYPE.mono.tool, paint.t.t2, label).flex_1().min_w_0().truncate();
  const { dir, name } = pathParts(label);
  return h_flex()
    .flex_1()
    .min_w_0()
    .when(dir !== "", (el) =>
      el.child(
        text(paint, "mono", TYPE.mono.tool, paint.t.t3, dir).min_w_0().flex_shrink(100).truncate()
      )
    )
    .child(text(paint, "mono", TYPE.mono.tool, paint.t.t1, name).min_w_0().truncate());
}

function fileRow(paint, file, index, ctx) {
  const op = opOf(file.op);
  const row = h_flex()
    .id(`agent-file-${index}`)
    .h(ROW)
    .flex_none()
    .items_center()
    .gap(SIZES.space[1])
    .rounded(SIZES.radius.chip)
    .tooltip(file.path)
    .child(
      text(paint, "mono", TYPE.mono.line, paint.t[op.token], op.letter)
        .w(OP_COLUMN)
        .flex_none()
        .text_center()
    )
    .child(fileName(paint, file, fileLabel(file, ctx.where)));
  if (file.glob) return row;
  return row
    .cursor_pointer()
    .hover((style) => style.bg(paint.t.hover))
    .on_click((_event, cx) => ctx.handlers.openFile(file, cx));
}

function stepText(activity) {
  return activity?.step?.text ?? MESSAGES.waiting;
}

function resolved(files, vars) {
  return files.map((file) => ({
    ...file,
    path: expandVariable(file.path, vars),
    to: expandVariable(file.to, vars),
  }));
}

function strip(state, handlers, paint) {
  const activity = state.entry.activity ?? null;
  const commands = activity?.commands ?? [];
  const files = resolved(activity?.files ?? [], assignmentsOf(commands));
  const running = activity?.running ?? null;
  const ctx = {
    where: whereOf(state.agent),
    expanded: state.expanded,
    copied: state.copied,
    handlers,
  };
  const card = v_flex()
    .w_full()
    .flex_none()
    .gap(SIZES.space[1])
    .p(CARD_PAD)
    .rounded(SIZES.radius.card)
    .bg(paint.t.raise)
    .child(text(paint, "pixel", TYPE.pixel.card, paint.t.t3, LABELS.doing))
    .child(
      text(paint, "body", STEP_SIZE, paint.t.t1, oneLine(stepText(activity))).line_height(STEP_LINE)
    )
    .when(running !== null, (el) => el.child(runningChip(paint, running, state.now, ctx.where)))
    .when(commands.length > 0, (el) => {
      const open = state.open.commands;
      const section = el.child(
        sectionHeader(paint, "commands", LABELS.commands, commands.length, open, handlers)
      );
      if (!open) return section;
      return section.child(
        listOf(
          "agent-commands",
          commands.map((command) => commandRow(paint, command, running, ctx))
        )
      );
    })
    .when(files.length > 0, (el) => {
      const open = state.open.files;
      const section = el.child(
        sectionHeader(paint, "files", LABELS.files, files.length, open, handlers)
      );
      if (!open) return section;
      return section.child(
        listOf(
          "agent-files",
          files.map((file, index) => fileRow(paint, file, index, ctx))
        )
      );
    });
  return v_flex()
    .w_full()
    .flex_none()
    .p(PAGE_PAD)
    .gap(SIZES.space[2])
    .child(identityRow(state.agent, paint, state.look))
    .child(card);
}

function noticeRow(paint, notice) {
  let token = "t3";
  if (Object.hasOwn(NOTICE_TOKEN, notice.level)) token = NOTICE_TOKEN[notice.level];
  return div()
    .w_full()
    .flex_none()
    .px(PAGE_PAD)
    .pb(PAGE_PAD)
    .child(text(paint, "body", TYPE.body.meta, paint.t[token], notice.text));
}

function messageCard(paint, title, lines) {
  return v_flex()
    .flex_1()
    .min_h_0()
    .items_center()
    .justify_center()
    .gap(SIZES.space[1])
    .p(PAGE_PAD * 2)
    .child(text(paint, "pixel", TYPE.pixel.label, paint.t.t2, title).text_center())
    .children(
      lines.map((line) => text(paint, "body", TYPE.body.meta, paint.t.t3, line).text_center())
    );
}

function latestPill(paint, handlers) {
  return h_flex()
    .id("agent-latest")
    .h(BUTTON)
    .px(SIZES.space[2])
    .items_center()
    .gap(SIZES.space[1])
    .rounded(SIZES.radius.pill)
    .bg(paint.t.blue)
    .cursor_pointer()
    .on_click((_event, cx) => handlers.latest(cx))
    .child(glyph("cursor-down", [12, 8], paint.t.onAccent))
    .child(
      text(paint, "pixel", TYPE.pixel.card, paint.t.onAccent, LABELS.latest).whitespace_nowrap()
    );
}

function earlierRow(paint, handlers) {
  return h_flex()
    .id("agent-earlier")
    .h(BUTTON)
    .flex_none()
    .items_center()
    .justify_center()
    .rounded(SIZES.radius.control)
    .bg(paint.t.raise)
    .cursor_pointer()
    .hover((style) => style.bg(paint.t.hover))
    .on_click((_event, cx) => handlers.earlier(cx))
    .child(text(paint, "pixel", TYPE.pixel.card, paint.t.t2, LABELS.earlier));
}

function transcript(state, handlers, paint, draw) {
  const { entry } = state;
  const context = {
    look: state.look,
    mascot: mascotIdOf(harnessOfRecord(state.agent)),
    paths: whereOf(state.agent),
    readOnly: true,
    now: state.now,
    expanded: state.expanded,
    copied: state.copied,
    handlers: handlers.cards,
  };
  const list = v_flex()
    .id("agent-transcript")
    .flex_1()
    .min_h_0()
    .overflow_y_scrollbar()
    .when(Boolean(state.scroll), (el) => el.track_scroll(state.scroll))
    .on_scroll_wheel((event, cx) => handlers.scrolled(event, cx))
    .p(PAGE_PAD)
    .gap(SIZES.space[1])
    .when(entry.more, (el) => el.child(earlierRow(paint, handlers)))
    .children(entry.items.map((item) => draw(item, context)));
  return v_flex()
    .relative()
    .flex_1()
    .min_h_0()
    .child(list)
    .when(!state.following, (el) =>
      el.child(
        div()
          .absolute()
          .bottom(PAGE_PAD)
          .right(PAGE_PAD * 2)
          .child(latestPill(paint, handlers))
      )
    );
}

function bodyOf(state, handlers, paint, draw) {
  const { agent, entry } = state;
  if (!agent.transcript) {
    const lines = [agent.description];
    if (isTerminalLead(agent)) lines.push(MESSAGES.afterReply);
    return messageCard(paint, MESSAGES.noTranscript, lines.filter(Boolean));
  }
  if (state.failure)
    return messageCard(paint, MESSAGES.unavailable, [failureText(state.failure, agent)]);
  if (state.unreadable === true)
    return messageCard(paint, MESSAGES.unavailable, [unreadableText(harnessIdOf(agent))]);
  if (!entry.open) return messageCard(paint, MESSAGES.loading, []);
  if (entry.items.length === 0) return messageCard(paint, MESSAGES.empty, []);
  return transcript(state, handlers, paint, draw);
}

function actionButton(paint, id, label, onClick) {
  return h_flex()
    .id(id)
    .h(BUTTON)
    .px(SIZES.space[2])
    .items_center()
    .rounded(SIZES.radius.control)
    .bg(paint.t.raise2)
    .cursor_pointer()
    .hover((style) => style.bg(paint.t.highlight))
    .on_click((_event, cx) => onClick(cx))
    .child(text(paint, "pixel", TYPE.pixel.card, paint.t.t1, label).whitespace_nowrap());
}

function actions(state, handlers, paint) {
  return h_flex()
    .w_full()
    .flex_none()
    .gap(SIZES.space[1])
    .px(PAGE_PAD)
    .py(SIZES.space[0])
    .bg(paint.t.band)
    .child(
      actionButton(paint, "agent-go-to-tab", LABELS.goToTab, (cx) =>
        handlers.goToTab(state.agent, cx)
      )
    );
}

export function renderAgentPage(state, handlers, draw = renderItem) {
  const paint = paintOf(state.look);
  if (paint === null) return div();
  const { agent } = state;
  const notice = state.entry.notice ?? null;
  return v_flex()
    .id("agent-page")
    .flex_1()
    .min_w_0()
    .min_h_0()
    .when(Boolean(state.focus), (el) => el.track_focus(state.focus))
    .on_mouse_down("left", () => state.focus?.focus())
    .on_key_down((event, cx) => {
      if (event.key === "escape") handlers.back(cx);
    })
    .child(strip(state, handlers, paint))
    .when(notice !== null, (el) => el.child(noticeRow(paint, notice)))
    .child(bodyOf(state, handlers, paint, draw))
    .when(isTerminalLead(agent), (el) => el.child(actions(state, handlers, paint)))
    .child(footerHints(hintsFor("agent"), state.look, SIZES.radius.drawer));
}

function focusTerminal(agent) {
  run("agent.focus", { terminal: agent.terminal });
}

export class AgentView extends View {
  init(props, cx) {
    this.cx = cx;
    this.scroll = ScrollHandle.new();
    this.focus = cx.focus_handle();
    this.following = true;
    this.paging = false;
    this.open = { commands: true, files: true };
    this.expanded = new Set();
    this.copied = null;
    this.tailer = createTailFollow(cx, {
      role: "agent",
      onItems: () => this.reveal(),
      isRunning: () => Boolean(this.entry().activity?.running),
    });
    this.shown = null;
    this.input = {};
    this.handlers = this.buildHandlers();
    this.accept(props);
  }

  update(props) {
    this.accept(props);
  }

  buildHandlers() {
    const pick =
      (name, fallback) =>
      (...args) =>
        (this.input[name] ?? fallback)(...args);
    return {
      back: pick("onBack", noop),
      openFile: pick("onOpenFile", noop),
      goToTab: pick("onGoToTab", focusTerminal),
      toggle: (section, cx) => {
        this.open = { ...this.open, [section]: !this.open[section] };
        cx.notify();
      },
      scrolled: (event, cx) => {
        if (event.delta.y <= 0 || !this.following) return;
        this.following = false;
        cx.notify();
      },
      latest: (cx) => {
        this.following = true;
        this.reveal();
        cx.notify();
      },
      earlier: (cx) => this.loadEarlier(cx),
      cards: {
        toggle: (key, cx) => this.toggleCard(key, cx),
        copied: (id, cx) => this.markCopied(id, cx),
      },
    };
  }

  accept(props) {
    const agent = props?.agent ?? null;
    const changed = !sameTail(this.shown, agent);
    this.input = props ?? {};
    this.shown = agent;
    if (!changed) {
      if (harnessIdOf(agent) !== DEFAULT_ID && !this.tailer.active()) this.enter(agent);
      return;
    }
    this.leave();
    this.following = true;
    this.enter(agent);
  }

  enter(agent) {
    const link = this.input.link;
    const args = tailArgs(agent, link);
    if (args === null || !link) return;
    this.tailer.start(link, args);
  }

  leave() {
    this.tailer.stop();
  }

  entry() {
    const key = this.shown?.key;
    if (!key || !this.input.link) return EMPTY_CHAT;
    return this.input.link.chat(key);
  }

  reveal() {
    if (!this.following) return;
    const count = rowCount(this.entry());
    if (count > 0) this.scroll.scroll_to_item(count - 1);
  }

  toggleCard(key, cx) {
    const expanded = new Set(this.expanded);
    if (!expanded.delete(key)) expanded.add(key);
    this.expanded = expanded;
    cx.notify();
  }

  markCopied(id, cx) {
    this.copied = id;
    cx.notify();
    this.cx.spawn(async (task) => {
      await task.sleep(COPIED_MS);
      if (this.copied !== id) return;
      this.copied = null;
      task.notify();
    });
  }

  loadEarlier(cx) {
    const first = this.entry().items[0];
    if (!first || this.paging || !this.tailer.active()) return;
    this.paging = true;
    this.following = false;
    const done = () => {
      this.paging = false;
      cx.notify();
    };
    this.tailer.more({ before: first.id, turns: TAIL_TURNS }).then(done, done);
  }

  render() {
    const agent = this.shown;
    if (!agent) return div();
    return recordMotion(this.input.moving, AGENT_PAGE, () =>
      renderAgentPage(
        {
          agent,
          look: this.input.look,
          entry: this.entry(),
          failure: this.tailer.failure(),
          open: this.open,
          following: this.following,
          unreadable: !offersReader(this.input.link, harnessIdOf(agent)),
          expanded: this.expanded,
          copied: this.copied,
          scroll: this.scroll,
          focus: this.focus,
          now: Date.now(),
        },
        this.handlers
      )
    );
  }
}
