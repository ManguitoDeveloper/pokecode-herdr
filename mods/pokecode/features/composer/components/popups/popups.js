import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { cursor, footerHints, headerBand, inFont, paintOf } from "../../../../shared/ui/bands.js";
import { hintsFor } from "../../../../shared/utils/hints.js";
import { gitArgs } from "../../../../shared/lib/git/git.js";
import {
  runsCell,
  slashCommands,
  slashRows,
  slashTrigger,
  SOURCE_TAGS,
} from "../slash/slash.view.js";
import { moveCursor } from "../../../../shared/ui/menu.js";
import { promptsOp } from "../../utils/history.js";
import { unavailableText } from "../../../terminal/controllers/mode.js";
import { harnessField } from "../../../../shared/lib/sessions/claude-tabs.js";
import { boxPaint, boxPanel } from "../../../../shared/ui/frames/components/box-frame.js";
import { isGame } from "../../../../shared/ui/style-kit.js";
import { SIZES, TYPE, withAlpha } from "../../../../shared/theme/tokens.js";
import { agyModels } from "./utils/antigravity.js";
import { antigravityChats } from "./utils/antigravity-chats.js";

export const POPUP_ROWS = 8;

const ROW_CAP = 100;
const FILE_CAP = 20000;
const FILE_TTL_MS = 30000;
const FILE_TIMEOUT_MS = 8000;
const ACTIVE_MS = 120000;
const FIELD_PENALTY = 10;
const LIST_PAD = 4;
const ROW_PAD_X = 4;
const ROW_GAP = 8;
const BAND_PAD_X = 12;
const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const BOUNDARY = /[\s/_\-.:]/;
const PRINTABLE = /^[^\p{C}]$/u;
const FILE_TRIGGER = /(^|\s)@([^\s@]*)$/;

const FILES_ARGV = gitArgs("ls-files", "-z", "--cached", "--others", "--exclude-standard");

const NOTICES = { loading: "Loading…", failed: "Could not load", filter: "Type to filter" };
const TAGS = { current: "Current", active: "Active", ...SOURCE_TAGS };
const TONES = { current: "blue", active: "amber", plain: "t3" };

const AGO_STEPS = [
  { under: HOUR, unit: MINUTE, suffix: "m" },
  { under: DAY, unit: HOUR, suffix: "h" },
  { under: 2 * WEEK, unit: DAY, suffix: "d" },
  { under: Infinity, unit: WEEK, suffix: "w" },
];

const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"];
const FAMILIES = ["opus", "sonnet", "haiku", "fable"];
const DATE_SUFFIX = /-\d{8}$/;

const EFFORT_TEXT = {
  low: ["Low", "Fastest, least thinking"],
  medium: ["Medium", "Balanced"],
  high: ["High", "Thinks harder on difficult work"],
  xhigh: ["Extra high", "Deep thinking for hard problems"],
  max: ["Max", "Most thinking, slowest"],
};

const MODES = [
  { value: "default", label: "Ask before edits", detail: "Asks before each edit or command" },
  {
    value: "acceptEdits",
    label: "Edit automatically",
    detail: "Applies edits, asks before commands",
  },
  { value: "plan", label: "Plan mode", detail: "Plans first, changes nothing until approved" },
  { value: "auto", label: "Auto", detail: "Decides what is safe to run" },
];

const COMMAND_POPUPS = { model: "model", effort: "effort", resume: "history" };

const KEEP = Object.freeze({ text: null, caret: null, open: null, request: null, chip: null });

const FONTS_LABEL_MONO = { label: "mono", detail: "body", grow: "detail" };
const FONTS_LABEL_BODY = { label: "body", detail: "body", grow: "detail" };
const FONTS_RECENT = { label: "body", detail: "body", grow: "label" };

const SIZE_OF = {
  label: { mono: TYPE.mono.code, body: TYPE.body.name },
  detail: { mono: TYPE.mono.line, body: TYPE.body.meta },
};

const baseName = (path) => path.replace(/\/+$/, "").split("/").pop();
const dirName = (path) => path.replace(/\/+$/, "").split("/").slice(0, -1).join("/");
const depthOf = (path) => path.replace(/\/+$/, "").split("/").length - 1;
const listOf = (reply, field) => (Array.isArray(reply?.[field]) ? reply[field] : []);
const scope = ({ chat, cwd }) => (chat ? { chat } : { cwd });
const outcome = (patch) => ({ ...KEEP, ...patch });

function fileRow(entry) {
  const name = baseName(entry.path);
  return {
    key: entry.path,
    label: entry.folder ? `${name}/` : name,
    detail: dirName(entry.path),
    tag: null,
    tone: "plain",
    depth: depthOf(entry.path),
    size: entry.path.length,
    fields: [name, entry.path],
    source: entry,
  };
}

function modelRow(model, context) {
  const here =
    Boolean(context.current) && [model.value, model.resolvedModel].includes(context.current);
  return {
    key: model.value,
    label: model.displayName ?? model.value,
    detail: model.disabled ?? model.description ?? "",
    tag: here ? "current" : null,
    tone: "current",
    fields: [model.displayName ?? "", model.value, model.description ?? ""],
    source: model,
    ...(model.disabled && { disabled: model.disabled }),
  };
}

function effortRow({ level, reason }, context) {
  const [label, detail] = EFFORT_TEXT[level] ?? [level, ""];
  return {
    key: level,
    label,
    detail: reason ?? detail,
    tag: level === context.current ? "current" : null,
    tone: "current",
    fields: [label, level],
    source: { level },
    disabled: reason,
  };
}

function modeReason(mode, context) {
  if (!(context.unreachable ?? []).includes(mode.value)) return null;
  return unavailableText(mode.value);
}

function modeRow(mode, context) {
  return {
    key: mode.value,
    label: mode.label,
    detail: mode.detail,
    tag: mode.value === context.current ? "current" : null,
    tone: "current",
    fields: [mode.label, mode.value],
    source: mode,
    disabled: modeReason(mode, context),
  };
}

function promptRow(prompt, context) {
  return {
    key: `${prompt.at ?? prompt.text}`,
    label: prompt.text.split("\n")[0],
    detail: ago(prompt.at, context.now),
    tag: null,
    tone: "plain",
    fields: [prompt.text],
    source: prompt,
  };
}

function sessionRow(session, context) {
  const recent = typeof context.now === "number" && context.now - session.updated < ACTIVE_MS;
  const here = Boolean(context.current) && context.current === session.session;
  const tags = [here ? "current" : null, recent ? "active" : null];
  return {
    key: session.session,
    label: session.title ?? session.firstPrompt ?? session.session,
    detail: ago(session.updated, context.now),
    tag: tags.find((tag) => tag !== null) ?? null,
    tone: here ? "current" : "active",
    fields: [session.title ?? "", session.firstPrompt ?? ""],
    source: session,
  };
}

function effortReason(model, level) {
  if (!model) return null;
  const name = model.displayName ?? model.value;
  if (model.supportsEffort !== true) return `${name} has no effort setting`;
  const levels = model.supportedEffortLevels;
  if (Array.isArray(levels) && !levels.includes(level))
    return `${name} does not support ${EFFORT_TEXT[level][0]}`;
  return null;
}

function findCurrent(models, current) {
  if (!current) return undefined;
  return (models ?? []).find((model) => [model.value, model.resolvedModel].includes(current));
}

function effortLevels(models, current) {
  const known = findCurrent(models, current);
  return EFFORT_LEVELS.map((level) => ({ level, reason: effortReason(known, level) }));
}

const idOf = (model) => model.resolvedModel ?? model.value;
const familyOf = (model) => FAMILIES.find((family) => idOf(model).includes(family)) ?? null;
const versionOf = (model) => (idOf(model).replace(DATE_SUFFIX, "").match(/\d+/g) ?? []).map(Number);

function newerFirst(a, b) {
  const left = versionOf(a);
  const right = versionOf(b);
  for (let at = 0; at < Math.max(left.length, right.length); at += 1) {
    const gap = (right[at] ?? 0) - (left[at] ?? 0);
    if (gap !== 0) return gap;
  }
  return 0;
}

function orderModels(models, current) {
  const here = findCurrent(models, current);
  const home = here ? familyOf(here) : null;
  const seen = [];
  for (const model of models) if (!seen.includes(familyOf(model))) seen.push(familyOf(model));
  const rank = (model) =>
    familyOf(model) === home && home !== null ? -1 : seen.indexOf(familyOf(model));
  return [...models].sort((a, b) => rank(a) - rank(b) || newerFirst(a, b));
}

function onlyOneCurrent(rows, current) {
  const exact = rows.findIndex((row) => row.key === current);
  const first = exact >= 0 ? exact : rows.findIndex((row) => row.tag === "current");
  return rows.map((row, at) =>
    row.tag === "current" && at !== first ? { ...row, tag: null } : row
  );
}

export function currentIndex(rows) {
  return Math.max(
    0,
    rows.findIndex((row) => row.tag === "current")
  );
}

function without(text, span, replacement = "") {
  const gap = replacement === "" && text[span.to] === " " ? 1 : 0;
  const next = text.slice(0, span.from) + replacement + text.slice(span.to + gap);
  return { text: next, caret: span.from + replacement.length };
}

function spanOf({ text, trigger }) {
  return trigger ?? { from: text.length, to: text.length };
}

function pickSlash(row, context) {
  const open = context.terminal ? null : (COMMAND_POPUPS[row.source.name] ?? null);
  const span = spanOf(context);
  if (open) return outcome({ ...without(context.text, span), open });
  const spaced = /\s/.test(context.text[span.to] ?? "");
  const edit = without(context.text, span, `/${row.source.name}${spaced ? "" : " "}`);
  return outcome({ ...edit, caret: edit.caret + (spaced ? 1 : 0) });
}

function pickFile(row, context) {
  const kind = row.source.folder ? "folder" : "file";
  return outcome({
    ...without(context.text, spanOf(context)),
    chip: { kind, path: row.source.path },
  });
}

const requestOutcome = (op, args) => outcome({ request: { op, args } });

const POPUPS = {
  slash: {
    title: "Commands",
    empty: "No matching commands",
    owns: false,
    shortFirst: true,
    fonts: FONTS_LABEL_MONO,
    request: (context) => ({ op: "commands", args: scope(context) }),
    items: (reply) => listOf(reply, "commands"),
    pick: pickSlash,
  },
  file: {
    title: "Files",
    empty: "No matching files",
    owns: false,
    shortFirst: true,
    fonts: FONTS_LABEL_MONO,
    request: () => null,
    items: (reply) => (Array.isArray(reply) ? reply : []),
    rowOf: fileRow,
    initial: (row) => row.depth === 0,
    pick: pickFile,
  },
  model: {
    title: "Model",
    empty: "No models available",
    owns: true,
    filters: true,
    shortFirst: false,
    fonts: FONTS_LABEL_BODY,
    request: (context) => ({
      op: "models",
      args: { ...scope(context), ...harnessField(context.harness) },
    }),
    items: (reply, context) =>
      context.harness
        ? agyModels(listOf(reply, "models"))
        : orderModels(listOf(reply, "models"), context.current),
    rowOf: modelRow,
    pick: (row, context) =>
      requestOutcome("model", { chat: context.chat, model: row.source.value }),
  },
  effort: {
    title: "Effort",
    empty: "This model has no effort levels",
    owns: true,
    shortFirst: false,
    fonts: FONTS_LABEL_BODY,
    request: () => null,
    items: (_reply, context) => effortLevels(context.models, context.model),
    rowOf: effortRow,
    pick: (row, context) =>
      requestOutcome("effort", { chat: context.chat, level: row.source.level }),
  },
  mode: {
    title: "Mode",
    empty: "No modes",
    owns: true,
    shortFirst: false,
    fonts: FONTS_LABEL_BODY,
    request: () => null,
    items: (_reply, context) => context.modes ?? MODES,
    rowOf: modeRow,
    pick: (row, context) => requestOutcome("mode", { chat: context.chat, mode: row.source.value }),
  },
  prompt: {
    title: "Prompt history",
    empty: "No earlier prompts here",
    owns: true,
    filters: true,
    shortFirst: false,
    fonts: FONTS_RECENT,
    request: (context) => promptsOp(context.cwd),
    items: (reply) => listOf(reply, "prompts"),
    rowOf: promptRow,
    pick: (row) => outcome({ text: row.source.text, caret: row.source.text.length }),
  },
  history: {
    title: "Chat history",
    empty: "No earlier chats in this project",
    owns: true,
    filters: true,
    shortFirst: false,
    fonts: FONTS_RECENT,
    request: (context) => ({
      op: "history",
      args: { cwd: context.cwd, ...(context.project ? { project: context.project } : {}) },
    }),
    items: (reply) => listOf(reply, "sessions"),
    rowOf: sessionRow,
    pick: (row, context) => {
      if (Boolean(context.current) && row.source.session === context.current) return outcome({});
      return requestOutcome("open", {
        cwd: row.source.cwd ?? context.cwd,
        resume: row.source.session,
        title: row.source.title,
      });
    },
  },
};

POPUPS.chats = {
  ...POPUPS.history,
  ...antigravityChats({ listOf, rowOf: sessionRow, outcome, requestOutcome }),
};

export const POPUP_KINDS = Object.keys(POPUPS);

export function ago(at, now) {
  if (typeof at !== "number" || typeof now !== "number") return "";
  const span = Math.max(0, now - at);
  if (span < MINUTE) return "just now";
  const step = AGO_STEPS.find((entry) => span < entry.under);
  return `${Math.floor(span / step.unit)}${step.suffix} ago`;
}

export function popupTrigger(text, caret = text.length) {
  if (typeof text !== "string" || text.startsWith("!")) return null;
  const slash = slashTrigger(text, caret);
  if (slash) return slash;
  const before = text.slice(0, caret);
  const file = FILE_TRIGGER.exec(before);
  if (!file) return null;
  return { kind: "file", query: file[2], from: file.index + file[1].length, to: caret };
}

export function popupNav(query = "") {
  return { index: 0, start: 0, query };
}

export function windowOf(index, count, start = 0, size = POPUP_ROWS) {
  const last = Math.max(0, count - size);
  if (index < start) return Math.min(last, index);
  if (index >= start + size) return Math.min(last, index - size + 1);
  return Math.min(start, last);
}

function moved(nav, index, count) {
  if (index === nav.index) return nav;
  return { ...nav, index, start: windowOf(index, count, nav.start) };
}

function isSubsequence(hay, needle) {
  let at = 0;
  for (const char of hay) {
    if (char === needle[at]) at += 1;
    if (at === needle.length) return true;
  }
  return false;
}

function scoreText(text, needle, loose) {
  const hay = text.toLowerCase();
  const at = hay.indexOf(needle);
  if (at === 0) return 0;
  if (at > 0) return BOUNDARY.test(hay[at - 1]) ? 1 : 2;
  if (loose && isSubsequence(hay, needle)) return 3;
  return null;
}

function scoreRow(fields, needle) {
  const scores = fields
    .map((field, at) => [scoreText(field, needle, at === 0), at])
    .filter(([score]) => score !== null);
  if (scores.length === 0) return null;
  return Math.min(...scores.map(([score, at]) => score + Math.min(at, 1) * FIELD_PENALTY));
}

export function popupRows(kind, items, query, context = {}) {
  if (kind === "slash") return slashRows(slashCommands(items), query);
  const def = POPUPS[kind];
  const built = (items ?? []).map((item) => def.rowOf(item, context));
  const rows = kind === "model" ? onlyOneCurrent(built, context.current) : built;
  const needle = (query ?? "").trim().toLowerCase();
  if (needle === "") return rows.filter(def.initial ?? (() => true)).slice(0, def.cap ?? ROW_CAP);
  const length = def.shortFirst ? (row) => row.size ?? row.label.length : () => 0;
  return rows
    .map((row, order) => ({ row, order, score: scoreRow(row.fields, needle) }))
    .filter((entry) => entry.score !== null)
    .sort((a, b) => a.score - b.score || length(a.row) - length(b.row) || a.order - b.order)
    .slice(0, def.cap ?? ROW_CAP)
    .map((entry) => entry.row);
}

export function popupItems(kind, reply, context = {}) {
  return POPUPS[kind].items(reply, context);
}

export function popupRequest(kind, context = {}) {
  return POPUPS[kind].request(context);
}

export function pickResult(kind, row, context = {}) {
  return POPUPS[kind].pick(row, { text: "", ...context });
}

export function parseFileList(stdout) {
  const paths = [
    ...new Set(
      String(stdout ?? "")
        .split("\0")
        .filter((path) => path !== "")
    ),
  ].slice(0, FILE_CAP);
  const folders = new Set();
  for (const path of paths) {
    let slash = path.indexOf("/");
    while (slash !== -1) {
      folders.add(path.slice(0, slash + 1));
      slash = path.indexOf("/", slash + 1);
    }
  }
  const tidy = [...folders].sort().map((path) => ({ path, folder: true }));
  return [...tidy, ...paths.map((path) => ({ path, folder: false }))];
}

export function createFileCache({
  exec,
  now = Date.now,
  ttlMs = FILE_TTL_MS,
  timeout = FILE_TIMEOUT_MS,
}) {
  const entries = new Map();
  const read = async (cwd) => {
    const result = await exec("git", FILES_ARGV, { cwd, timeout }).catch(() => null);
    if (result?.code !== 0) return null;
    return parseFileList(result.stdout);
  };
  return {
    async list(cwd) {
      const known = entries.get(cwd);
      if (known && now() - known.at < ttlMs) return (await known.pending) ?? [];
      const entry = { at: now(), pending: read(cwd) };
      entries.set(cwd, entry);
      const items = await entry.pending;
      if (items === null && entries.get(cwd) === entry) entries.delete(cwd);
      return items ?? [];
    },
    drop(cwd) {
      entries.delete(cwd);
    },
  };
}

const CHORDS = { enter: "pick", tab: "complete", escape: "close" };
const ROW_ACTIONS = new Set(["pick", "complete"]);
const STEP_CHORDS = { up: "up", down: "down", "ctrl-p": "up", "ctrl-n": "down" };
const ERASE_CHORDS = new Set(["alt-backspace", "cmd-backspace"]);

function typed(nav, query) {
  if (query === nav.query) return { nav, action: null, handled: true };
  return { nav: popupNav(query), action: null, handled: true };
}

export function popupKey(kind, nav, event, count) {
  const idle = { nav, action: null, handled: false };
  const chord = event.keystroke ?? event.key;
  const action = CHORDS[chord];
  if (action === "close") return { nav, action, handled: true };
  if (ROW_ACTIONS.has(action)) return count > 0 ? { nav, action, handled: true } : idle;
  const step = STEP_CHORDS[chord];
  if (step && count > 0)
    return {
      nav: moved(nav, moveCursor(nav.index, step, count), count),
      action: null,
      handled: true,
    };
  if (step || !POPUPS[kind].filters) return idle;
  if (chord === "backspace") return typed(nav, [...nav.query].slice(0, -1).join(""));
  if (ERASE_CHORDS.has(chord)) return typed(nav, "");
  const held = event.modifiers?.control || event.modifiers?.platform || event.modifiers?.alt;
  if (!held && PRINTABLE.test(event.key_char ?? "")) return typed(nav, nav.query + event.key_char);
  return idle;
}

export function popupWheel(nav, event, count) {
  const lines = event.delta_lines?.y;
  const pixels = event.delta?.y ?? 0;
  const step = lines === undefined ? -Math.trunc(pixels / SIZES.startMenu.row) : -Math.sign(lines);
  if (step === 0 || count === 0) return nav;
  return moved(nav, Math.min(count - 1, Math.max(0, nav.index + step)), count);
}

function cell(text, spec, paint) {
  return inFont(div(), paint.fonts[spec.font])
    .when(spec.grow, (el) => el.flex_1().min_w_0())
    .when(!spec.grow, (el) => el.flex_none())
    .truncate()
    .whitespace_nowrap()
    .text_size(spec.size)
    .text_color(spec.color)
    .child(text);
}

function labelView(row, spec, paint) {
  if (row.runs) return runsCell(row.runs, spec, paint);
  return cell(row.label, spec, paint);
}

function tagView(row, paint) {
  return inFont(div(), paint.fonts.small)
    .flex_none()
    .text_size(TYPE.small.hint)
    .text_color(paint.t[TONES[row.tone]])
    .child(TAGS[row.tag]);
}

function rowView(kind, row, at, state, handlers, paint) {
  const def = POPUPS[kind];
  const selected = at === state.nav.index;
  const ring = withAlpha(paint.t.selectedRing, 0);
  const spec = (part, color) => ({
    font: def.fonts[part],
    size: SIZE_OF[part][def.fonts[part]],
    color,
    grow: def.fonts.grow === part,
  });
  return h_flex()
    .id(`composer-popup-${kind}-${at}`)
    .flex_none()
    .h(SIZES.startMenu.row)
    .px(ROW_PAD_X)
    .gap(ROW_GAP)
    .items_center()
    .cursor_pointer()
    .rounded(SIZES.radius.control)
    .border(1)
    .border_color(selected ? paint.t.selectedRing : ring)
    .when(selected, (el) => el.bg(paint.t.selected))
    .hover((s) => s.bg(paint.t.hover))
    .on_click((_event, cx) => handlers.pick(row, cx))
    .child(cursor(selected, paint.reduceMotion, state.look, true, paint))
    .child(labelView(row, spec("label", row.disabled ? paint.t.t3 : paint.t.t1), paint))
    .when(row.detail !== "", (el) => el.child(cell(row.detail, spec("detail", paint.t.t3), paint)))
    .when(Boolean(row.tag), (el) => el.child(tagView(row, paint)));
}

function noticeRow(text, paint) {
  return h_flex()
    .flex_none()
    .h(SIZES.startMenu.row)
    .px(BAND_PAD_X)
    .items_center()
    .child(
      cell(text, { font: "body", size: TYPE.body.meta, color: paint.t.t3, grow: true }, paint)
    );
}

function filterRow(state, paint) {
  const query = state.nav.query;
  const shown =
    query === "" ? { text: NOTICES.filter, color: paint.t.t3 } : { text: query, color: paint.t.t1 };
  return h_flex()
    .flex_none()
    .h(SIZES.startMenu.row)
    .px(BAND_PAD_X)
    .gap(ROW_GAP)
    .items_center()
    .border_b(1)
    .border_color(paint.t.hairline)
    .child(
      cell(
        shown.text,
        { font: "body", size: TYPE.body.name, color: shown.color, grow: true },
        paint
      )
    )
    .child(div().flex_none().w(1).h(SIZES.cursor.height).bg(paint.t.blue));
}

function countView(nav, count, paint) {
  if (count === 0) return null;
  return inFont(div(), paint.fonts.small)
    .text_size(TYPE.small.hint)
    .text_color(paint.t.t3)
    .child(`${nav.index + 1}/${count}`);
}

function noticeOf(def, state) {
  if (state.loading) return NOTICES.loading;
  if (typeof state.failed === "string") return `${NOTICES.failed}: ${state.failed}`;
  if (state.failed) return NOTICES.failed;
  return def.empty;
}

function bodyOf(kind, rows, state, handlers, paint) {
  if (rows.length === 0) return noticeRow(noticeOf(POPUPS[kind], state), paint);
  const start = windowOf(state.nav.index, rows.length, state.nav.start);
  const shown = rows.slice(start, start + POPUP_ROWS);
  return v_flex()
    .flex_none()
    .p(LIST_PAD)
    .children(
      shown.map((row, offset) => rowView(kind, row, start + offset, state, handlers, paint))
    );
}

function bandRound(paint) {
  if (isGame(paint.style)) return 0;
  return SIZES.radius.card - 1;
}

export function renderPopup(kind, state, handlers) {
  const def = POPUPS[kind];
  const base = paintOf(state.look);
  if (!def || !base) return div();
  const paint = boxPaint(base);
  const nav = state.nav ?? popupNav();
  const view = { ...state, nav };
  const rows = popupRows(kind, state.items, nav.query, state.context);
  return boxPanel(v_flex().id(`composer-popup-${kind}`), paint, {
    token: "glassPill",
    radius: SIZES.radius.card,
  })
    .flex_none()
    .w_full()
    .when(Boolean(state.focus), (el) => el.track_focus(state.focus))
    .when(def.owns, (el) => el.on_mouse_down_out((_event, cx) => handlers.close(cx)))
    .on_scroll_wheel((event, cx) => {
      const next = popupWheel(nav, event, rows.length);
      if (next !== nav) handlers.change(next, cx);
    })
    .on_key_down((event, cx) => {
      const next = popupKey(kind, nav, event, rows.length);
      if (!next.handled) return;
      cx.stop_propagation();
      if (next.action === "pick") handlers.pick(rows[nav.index], cx);
      if (next.action === "close") handlers.close(cx);
      if (next.nav !== nav) handlers.change(next.nav, cx);
    })
    .child(
      headerBand({
        title: def.title,
        right: countView(nav, rows.length, paint),
        look: state.look,
        round: bandRound(paint),
        paint,
      })
    )
    .when(def.filters, (el) => el.child(filterRow(view, paint)))
    .child(bodyOf(kind, rows, view, handlers, paint))
    .child(footerHints(hintsFor("popup"), state.look, bandRound(paint), paint));
}
