import {
  agentRef,
  tabIndex,
  titleOf,
} from "../../features/sidebar/components/agents/agents.model.js";
import { BENCH_VIEWS, DEFAULT_BENCH } from "../../features/bench/link.js";
import { nameOf, parseNames } from "../../shared/lib/sessions/chat-names.js";
import {
  DISMISS_ACTION,
  ENGINE_ACTIONS,
  SIGN_IN_ACTION,
  TRUST_ACTION,
} from "../../features/chat/components/ask-cards.js";
import {
  INSTANT,
  SIDEBAR_STATES,
  ZERO_RECT,
  blurPlacement,
  herdZone,
  layoutRects,
} from "../../shared/ui/glass.js";
import { pillRect } from "../../features/hud/hud.model.js";
import { harnessOfPane } from "../../shared/lib/harness/harness.js";
import { harnessField } from "../../shared/lib/sessions/claude-tabs.js";
import { busyLeads } from "../../shared/ui/mascot/mascot.model.js";
import { SIZES } from "../../shared/theme/tokens.js";
import { tailRef } from "../../shared/store/tail-store.js";
import { shownTab } from "../../features/transition/transition.js";
import { DEFAULT_ID } from "../../shared/lib/harness/harness.js";
import { kindOfHelper } from "../../shared/lib/roster/teams.js";

export const UI_FILE = ".pokecode-ui.json";
const PAGES = ["chat", "usage", "progress", "radio"];
const CHAT_LEAD = "chat:";
export const NONE = Object.freeze({ type: "none" });
const POWER_FONTS = Object.freeze({ pixel: "Power Green", small: "Power Green Small" });
export const EMPTY_SCENE = Object.freeze({ blur: null, world: null, zoom: 1, policy: INSTANT });

const LEAD_STATUS = Object.freeze({
  starting: "working",
  working: "working",
  blocked: "blocked",
  error: "blocked",
  done: "done",
  idle: "idle",
});
const MENU_PAD_Y = 4;
const MENU_DIVIDER = 9;
const STATE_FIELDS = ["state", "model", "modelName", "effort", "mode"];
const NEEDS_SIGN_IN =
  /sign[- ]?in|log[- ]?in|logged in|authenticat|unauthori[sz]ed|credential|api key/i;
export const SIGN_IN_TAB = Object.freeze({
  name: "Sign in to Claude",
  argv: Object.freeze(["claude", "/login"]),
});
export const TRUST_TAB = Object.freeze({
  name: "Trust this folder",
  argv: Object.freeze(["claude"]),
});

function nextIn(list, value) {
  return list[(list.indexOf(value) + 1) % list.length];
}

export const nextSidebar = (state) => nextIn(SIDEBAR_STATES, state);

export function defaultUi(width) {
  return { width, open: true, sidebar: "open", page: "chat", bench: DEFAULT_BENCH, names: {} };
}

export function parseUi(text, fallback) {
  let data = null;
  try {
    data = JSON.parse(text ?? "null");
  } catch {
    data = null;
  }
  if (data === null || typeof data !== "object") return fallback;
  return {
    width: data.width > 0 ? data.width : fallback.width,
    open: typeof data.open === "boolean" ? data.open : fallback.open,
    sidebar: SIDEBAR_STATES.includes(data.sidebar) ? data.sidebar : fallback.sidebar,
    page: PAGES.includes(data.page) ? data.page : fallback.page,
    bench: parseBench(data.bench, fallback.bench),
    names: parseNames(data.names),
  };
}

function parseBench(value, fallback) {
  if (value === null || typeof value !== "object") return fallback;
  return {
    open: typeof value.open === "boolean" ? value.open : fallback.open,
    view: BENCH_VIEWS.includes(value.view) ? value.view : fallback.view,
  };
}

export function sceneFonts(fonts) {
  if (fonts?.pixel === POWER_FONTS.pixel && fonts.small === POWER_FONTS.small) return fonts;
  return null;
}

export function sceneKey(scene) {
  if (scene.blur === null || scene.world === null) return "none";
  const { offset, field } = scene.world;
  return JSON.stringify([
    scene.blur,
    offset.x,
    offset.y,
    field.width,
    field.height,
    scene.zoom,
    scene.policy.easing,
  ]);
}

export function sidebarBlur(rect, scene) {
  if (!rect || scene.blur === null || scene.world === null) return null;
  return { file: scene.blur, ...blurPlacement(rect, scene.zoom, scene.world) };
}

export function sidebarWithBlur(props, rect, scene) {
  return { ...props, blur: sidebarBlur(rect, scene) };
}

export const EXPECT_MS = 1200;

export function expectTab(spaces, tab, now) {
  const space = spaces.find((item) => item.active);
  const from = shownTab(spaces);
  if (!tab || tab === from || !space || !space.tabs.some((item) => item.id === tab)) return null;
  return { tab, from, until: now + EXPECT_MS };
}

export function expectedTab(expected, spaces, now) {
  if (expected === null || now >= expected.until) return null;
  if (shownTab(spaces) !== expected.from) return null;
  return expected.tab;
}

export function chatParked(ui, moved) {
  return ui.open !== true && !moved;
}

export function chatWithScene(props, scene, inner, parked = false, owner = null) {
  return { ...props, blur: scene.blur, world: scene.world, zoom: scene.zoom, inner, parked, owner };
}

export function benchParked(ui, moved) {
  return ui.bench.open !== true && !moved;
}

export function benchWithScene(props, scene, inner, parked = false) {
  return { ...props, blur: scene.blur, world: scene.world, zoom: scene.zoom, inner, parked };
}

export function benchCovers(ui, rects) {
  if (ui.bench.open !== true) return [];
  return [rects.bench];
}

export function mapCovered(ui, rects) {
  if (ui.bench.open !== true || !rects?.bench) return false;
  const { bench, free } = rects;
  return (
    bench.left <= free.left &&
    bench.top <= free.top &&
    bench.left + bench.width >= free.left + free.width &&
    bench.top + bench.height >= free.top + free.height
  );
}

export function uiText(ui) {
  return `${JSON.stringify({ width: ui.width, open: ui.open, sidebar: ui.sidebar, page: PAGES.includes(ui.page) ? ui.page : "chat", bench: ui.bench, names: ui.names })}\n`;
}

export function chatId(address) {
  if (typeof address !== "string" || !address.startsWith(CHAT_LEAD)) return null;
  return address.slice(CHAT_LEAD.length);
}

function placeOf(spaces, tabId) {
  for (const space of spaces) {
    const tab = space.tabs.find((candidate) => candidate.id === tabId);
    if (tab) return { space, tab };
  }
  return null;
}

export function chatLeads(summaries, spaces) {
  const leads = [];
  for (const chat of summaries) {
    const status = LEAD_STATUS[chat.state];
    const place = placeOf(spaces, chat.tab);
    if (status === undefined || place === null) continue;
    leads.push({
      address: `${CHAT_LEAD}${chat.chat ?? chat.id}`,
      tab: place.tab.id,
      space: place.space.id,
      space_name: place.space.name,
      tab_name: place.tab.name,
      status,
    });
  }
  return leads;
}

export function busyTabs({ helpers, terminals, panes, metas }) {
  const busy = busyLeads(helpers, terminals);
  const tabs = new Set(
    panes.filter((pane) => pane.terminal && busy.has(pane.terminal)).map((pane) => pane.tab)
  );
  for (const meta of metas) if (busy.has(`${CHAT_LEAD}${meta.chat}`)) tabs.add(meta.tab);
  return tabs;
}

export function engineBox(notice) {
  if (!notice || notice.level !== "error") return null;
  const box = { kind: "engine", id: "engine-notice", title: "Chat engine", text: notice.text };
  if (!NEEDS_SIGN_IN.test(String(notice.text))) return box;
  return { ...box, actions: [SIGN_IN_ACTION, ...ENGINE_ACTIONS] };
}

export function trustBox(notice, state) {
  if (notice?.kind !== "trust_needed" || state !== "error") return null;
  return {
    kind: "engine",
    id: "engine-trust",
    title: "Folder not trusted",
    text: notice.text,
    actions: [TRUST_ACTION, DISMISS_ACTION],
  };
}

export function leadFiles(says) {
  const files = new Map();
  for (const data of says) {
    if (
      !data ||
      typeof data.agent === "string" ||
      (data.harness ?? DEFAULT_ID) !== DEFAULT_ID ||
      typeof data.terminal !== "string" ||
      typeof data.transcript !== "string" ||
      !(data.at > 0)
    )
      continue;
    const known = files.get(data.terminal);
    if (known && known.at >= data.at) continue;
    files.set(data.terminal, {
      transcript: data.transcript,
      cwd: typeof data.cwd === "string" ? data.cwd : null,
      at: data.at,
    });
  }
  return files;
}

export function transcriptRecord(files) {
  return Object.fromEntries([...files].map(([terminal, file]) => [terminal, file.transcript]));
}

export function helperTarget(helper, ctx) {
  const row = {
    kind: "helper",
    key: `helper:${helper.key}`,
    title: helper.text || helper.type || "Helper",
    face: { species: kindOfHelper(ctx.kinds ?? {}, helper.harness, helper.type)?.id ?? null },
    helper,
    lead: helper.lead,
    terminal: helper.terminal ?? null,
    status: helper.status,
  };
  return { type: "agent", ref: tailRef(agentRef(row), ctx.home) };
}

export function agentTitle(agent, names) {
  return nameOf(names, agent.terminal) ?? agent.autoTitle ?? agent.title;
}

const sessionHarness = (file, agent) => file?.harness ?? harnessOfPane(agent)?.id ?? null;

export function leadTarget(address, ctx) {
  const id = chatId(address);
  if (id !== null) {
    const meta = ctx.chats.get(id);
    if (!meta) return NONE;
    return { type: "chat", chat: id, tab: meta.tab ?? null };
  }
  const agent = ctx.agents.find((candidate) => candidate.address === address);
  if (!agent) return NONE;
  const file = ctx.files.get(address) ?? null;
  const tab = tabIndex(ctx.spaces).get(agent.tab)?.tab ?? null;
  const autoTitle = titleOf(agent, tab);
  const row = {
    kind: "terminal",
    key: address,
    title: nameOf(ctx.names, address) ?? autoTitle,
    autoTitle,
    harness: sessionHarness(file, agent),
    terminal: address,
    cwd: file?.cwd ?? agent.cwd ?? null,
    status: agent.status ?? "idle",
    lead: address,
  };
  return { type: "agent", ref: tailRef(agentRef(row, transcriptRecord(ctx.files)), ctx.home) };
}

export function menuHeight(entries, inset = 0) {
  const groups = new Set(entries.map((entry) => entry.group)).size;
  return (
    2 * MENU_PAD_Y +
    entries.length * SIZES.startMenu.row +
    Math.max(0, groups - 1) * MENU_DIVIDER +
    SIZES.band +
    inset
  );
}

function menuSize(drawers) {
  if (!drawers.menu) return { height: 0, extra: 0 };
  if (drawers.menuBox)
    return { height: drawers.menuBox.height, extra: drawers.menuBox.width - SIZES.startMenu.width };
  return {
    height: menuHeight(drawers.entries, drawers.menuInset?.height),
    extra: drawers.menuInset?.width ?? 0,
  };
}

export function drawerRects(size, drawers) {
  const menu = menuSize(drawers);
  return layoutRects(size, {
    sidebar: drawers.sidebar,
    chat: drawers.open,
    chatWidth: drawers.width,
    startMenu: menu.height,
    menuExtra: menu.extra,
    usageCard: drawers.card,
    docked: drawers.docked === true,
    railInset: drawers.railInset,
  });
}

export function cameraRegion(rects, covered = []) {
  return herdZone(
    rects.free,
    { hud: rects.hud, startMenu: ZERO_RECT, usageCard: ZERO_RECT },
    covered
  );
}

export function pointIn(rect, point) {
  if (!rect || !point) return false;
  return (
    point.x >= rect.left &&
    point.y >= rect.top &&
    point.x < rect.left + rect.width &&
    point.y < rect.top + rect.height
  );
}

export function coveredBy(rects, point, extras = []) {
  const parts = [rects.sidebar, rects.chat, rects.startMenu, rects.usageCard, ...extras];
  return parts.some((rect) => pointIn(rect, point));
}

export function hudPillAt(plan, rects, point) {
  return plan.shown.find((placed) => pointIn(pillRect(rects.hud, placed), point)) ?? null;
}

const MENU_PILL_KINDS = new Set(["menu", "overflow"]);

export function onMenuPill(plan, rects, point) {
  const placed = hudPillAt(plan, rects, point);
  return placed !== null && MENU_PILL_KINDS.has(placed.kind);
}

export function hudCovers(plan, rects, point) {
  return hudPillAt(plan, rects, point) !== null;
}

export function composerKey(meta) {
  const fields = STATE_FIELDS.map((field) => String(meta?.[field] ?? ""));
  return [...fields, ...Object.values(harnessField(meta?.harness))].join("|");
}

export function composerMeta(meta) {
  const fields = Object.fromEntries(STATE_FIELDS.map((field) => [field, meta?.[field] ?? null]));
  return { ...fields, ...harnessField(meta?.harness) };
}

export function panelLeft(hudRect, placed, panelWidth, free) {
  const wanted = hudRect.left + placed.x;
  const widest = free.left + free.width - panelWidth;
  return Math.max(free.left, Math.min(wanted, widest));
}
