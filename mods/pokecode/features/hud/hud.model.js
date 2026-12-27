import { RADIO_TITLE_MAX } from "../../shared/constants/radio-title.constants.js";
import { SIZES, TYPE } from "../../shared/theme/tokens.js";
import { titlePillLayout } from "../../shared/utils/title-pill.js";
import { createGitStat } from "../../shared/lib/git/stat.js";
import { COUNT_BUDGET, STATUS_BUDGET_SUMMARY, fitStatus } from "./utils/status-fit.js";
import { compactCount, workingText } from "./utils/working.js";
import { hasSprite } from "./components/sprite/sprite.model.js";

export const HUD_PRIORITY = [
  "status",
  "menu",
  "chat",
  "home",
  "changes",
  "files",
  "menus",
  "prs",
  "gallery",
  "containers",
  "theme",
  "radio",
];
const LOCKED_KINDS = ["status", "menu"];
export const PILL_VIEW = Object.freeze({
  files: "explorer",
  changes: "scm",
  gallery: "gallery",
  prs: "github",
  containers: "containers",
});
export const LABELS = Object.freeze({
  title: "PokeCode",
  home: "Home",
  files: "Files",
  changes: "Changes",
  gallery: "Gallery",
  prs: "PRs",
  containers: "Containers",
  menu: "Menu",
  chat: "Chat",
  radio: "Radio",
});
const REFRESH_MS = 20_000;
export const GROUP_GAP = 2 * SIZES.hud.gap;
export const PILL = Object.freeze({
  padX: 14,
  padCompact: 9,
  iconGap: 6,
  dot: 8,
  divider: 1,
  krabby: 18,
  menuIcon: 22,
  panelIcon: SIZES.hud.icon,
  round: SIZES.hud.toggle,
  badgeGap: 4,
});

export const OVERFLOW_PILL = Object.freeze({
  id: "overflow",
  kind: "overflow",
  group: "right",
  label: "...",
  full: PILL.round,
});

const PIXEL_EM = 12;
const PIXEL_DEFAULT_ADVANCE = 6;
const PIXEL_ADVANCES = Object.freeze(
  Object.fromEntries(
    Object.entries({
      2: "·",
      3: " !'(),.:;il|¡¦ìíî",
      4: '"[]`j{}´¹',
      5: "1r°²³¸ï",
      7: "~¤«»Ð",
      8: "=Øø",
      9: "#@©®",
      10: "½Ææ",
      11: "¼¾",
    }).flatMap(([advance, chars]) => [...chars].map((char) => [char, Number(advance)]))
  )
);
const MONO_ADVANCE = 0.6;
const GAP = SIZES.hud.gap;
const NO_ROOM = Object.freeze({ left: 0, top: 0, right: 0, bottom: 0 });
const MINUS = "−";

function pixelAdvance(text) {
  return [...String(text)].reduce(
    (sum, char) => sum + (PIXEL_ADVANCES[char] ?? PIXEL_DEFAULT_ADVANCE),
    0
  );
}

export function textWidth(text, size, family = "pixel") {
  if (family === "mono") return Math.ceil(String(text).length * size * MONO_ADVANCE);
  return Math.ceil((pixelAdvance(text) * size) / PIXEL_EM);
}

const pixelWidth = (text) => textWidth(text, TYPE.pixel.hud);
const monoWidth = (text) => textWidth(text, TYPE.mono.chip, "mono");
const radioPad = SIZES.hud.badgePad + SIZES.space[0];
const RADIO_GLYPH = 10;

function radioPill(radio, room) {
  const title = Math.min(RADIO_TITLE_MAX, textWidth(radio.title, TYPE.body.meta, "mono"));
  const full =
    room.left +
    room.right +
    2 * radioPad +
    RADIO_GLYPH +
    SIZES.hud.labelGap +
    title +
    SIZES.hud.labelGap +
    pixelWidth(radio.label);
  return { id: "radio", kind: "radio", group: "right", label: LABELS.radio, radio, full };
}

export function badgeText(stat) {
  if (!stat || stat.added + stat.removed === 0) return null;
  return `+${stat.added} ${MINUS}${stat.removed}`;
}

function spritePill({ id, kind, group, label, icon, badge = null }) {
  const badgeWidth = badge === null ? 0 : monoWidth(badge) + 2 * SIZES.hud.badgePad;
  const trail = badgeWidth === 0 ? 0 : PILL.badgeGap + badgeWidth;
  return {
    id,
    kind,
    group,
    label,
    icon,
    badge,
    badgeWidth,
    sprite: true,
    full: PILL.round + trail,
  };
}

function iconPill({ id, kind, group, label, icon, iconSize, badge = null }) {
  if (icon !== null && hasSprite(icon)) return spritePill({ id, kind, group, label, icon, badge });
  const badgeW = badge === null ? 0 : PILL.iconGap + monoWidth(badge);
  if (icon === null)
    return {
      id,
      kind,
      group,
      label,
      icon,
      iconSize,
      badge,
      full: PILL.padX * 2 + pixelWidth(label) + badgeW,
    };
  const full = PILL.padX * 2 + iconSize + PILL.iconGap + pixelWidth(label) + badgeW;
  const compact = Math.max(PILL.round, PILL.padCompact * 2 + iconSize + badgeW);
  return { id, kind, group, label, icon, iconSize, badge, full, compact };
}

const STATUS_TEXT_BUDGET = pixelWidth(workingText(STATUS_BUDGET_SUMMARY));
const COUNT_ROW_BUDGET = PILL.iconGap + PILL.dot + PILL.iconGap + pixelWidth(COUNT_BUDGET);

function statusPill({ working, blocked, helpers, mascots }) {
  const text = fitStatus({ working, blocked, helpers }, STATUS_TEXT_BUDGET, pixelWidth);
  const count = compactCount({ working, blocked });
  const shown = mascots?.length ?? 1;
  const faces = shown * PILL.krabby + (shown - 1) * PILL.iconGap;
  const row2Full =
    faces +
    PILL.iconGap +
    pixelWidth(LABELS.title) +
    2 * PILL.iconGap +
    PILL.divider +
    PILL.iconGap +
    PILL.dot +
    PILL.iconGap +
    STATUS_TEXT_BUDGET;
  const row2Compact = faces + COUNT_ROW_BUDGET;
  return {
    ...(mascots && { mascots }),
    id: "status",
    kind: "status",
    group: "center",
    label: LABELS.title,
    status: text,
    working,
    blocked,
    count,
    quiet: working + blocked + helpers === 0,
    row2Full,
    row2Compact,
    full: titlePillLayout(SIZES, row2Full).rect.width,
    compact: titlePillLayout(SIZES, row2Compact).rect.width,
  };
}

export function pillRect(hud, placed) {
  const height = placed.id === "status" ? SIZES.topRow.height : SIZES.hud.height;
  return {
    left: hud.left + placed.x,
    top: hud.top + (hud.height - height) / 2,
    width: placed.width,
    height,
  };
}

function homePill(hasIcon) {
  const icon = hasIcon("home") ? "home" : null;
  return iconPill({
    id: "home",
    kind: "home",
    group: "center",
    label: LABELS.home,
    icon,
    iconSize: PILL.menuIcon,
  });
}

function chatPill(unread) {
  return {
    ...spritePill({ id: "chat", kind: "chat", group: "right", label: LABELS.chat, icon: "chat" }),
    unread,
  };
}

function panelPills(changes, hasIcon) {
  const badge = badgeText(changes);
  const make = (kind) =>
    iconPill({
      id: kind,
      kind,
      group: "right",
      label: LABELS[kind],
      icon: hasIcon(kind) ? kind : null,
      iconSize: PILL.panelIcon,
      badge: kind === "changes" ? badge : null,
    });
  return {
    files: make("files"),
    changes: make("changes"),
    gallery: make("gallery"),
    prs: make("prs"),
    containers: make("containers"),
  };
}

export function buildPills(input = {}) {
  const {
    working = 0,
    blocked = 0,
    helpers = 0,
    mascots,
    menus = [],
    changes = null,
    chatOpen = true,
    unread = false,
    radio = null,
    radioRoom = NO_ROOM,
    hasIcon = () => false,
  } = input;
  const panels = panelPills(changes, hasIcon);
  const menuPills = menus.map((menu) =>
    iconPill({
      id: menu.id,
      kind: "menus",
      group: "center",
      label: menu.label,
      icon: hasIcon(menu.icon) ? menu.icon : null,
      iconSize: PILL.menuIcon,
    })
  );
  const theme = {
    id: "theme",
    kind: "theme",
    group: "right",
    label: "",
    sprite: true,
    full: PILL.round,
  };
  const menu = spritePill({
    id: "menu",
    kind: "menu",
    group: "right",
    label: LABELS.menu,
    icon: "menu",
  });
  const right = [
    panels.files,
    panels.changes,
    panels.gallery,
    panels.prs,
    panels.containers,
    theme,
    menu,
  ];
  if (radio !== null) right.unshift(radioPill(radio, radioRoom));
  if (!chatOpen) right.push(chatPill(unread));
  return [
    statusPill({ working, blocked, helpers, mascots }),
    ...menuPills,
    homePill(hasIcon),
    ...right,
  ];
}

const widthOf = (pill, compact) =>
  compact && pill.compact !== undefined ? pill.compact : pill.full;

function span(list, compact) {
  return list.reduce((sum, pill, at) => sum + widthOf(pill, compact) + (at > 0 ? GAP : 0), 0);
}

function place(list, compact, start) {
  let x = start;
  return list.map((pill) => {
    const width = widthOf(pill, compact);
    const placed = { id: pill.id, kind: pill.kind, group: pill.group, x, width };
    x += width + GAP;
    return placed;
  });
}

function arrange(pills, compact, freeWidth) {
  const center = pills.filter((pill) => pill.group === "center");
  const right = pills.filter((pill) => pill.group === "right");
  const centerW = span(center, compact);
  const rightW = span(right, compact);
  const linked = centerW > 0 && rightW > 0 ? GROUP_GAP : 0;
  const rightWanted = freeWidth - rightW;
  const centerLeft = 0;
  const rightLeft = Math.max(rightWanted, centerLeft + centerW + linked);
  const end = Math.max(centerW > 0 ? centerLeft + centerW : 0, rightW > 0 ? rightLeft + rightW : 0);
  return {
    shown: [...place(center, compact, centerLeft), ...place(right, compact, rightLeft)],
    compact,
    fits: end <= freeWidth,
  };
}

function removalOrder(pills) {
  const rank = (kind) => {
    const at = HUD_PRIORITY.indexOf(kind);
    if (at === -1) return Infinity;
    return at;
  };
  const kinds = [...new Set(pills.map((pill) => pill.kind))].filter(
    (kind) => !LOCKED_KINDS.includes(kind)
  );
  return kinds.sort((a, b) => rank(b) - rank(a));
}

function withMarker(live) {
  const at = live.findIndex((pill) => pill.kind === "menu");
  if (at === -1) return [...live, OVERFLOW_PILL];
  return [...live.slice(0, at), OVERFLOW_PILL, ...live.slice(at)];
}

function result(arranged, pills, removed) {
  const gone = new Set(removed);
  const overflow = pills.filter((pill) => gone.has(pill.id)).map((pill) => pill.id);
  return { shown: arranged.shown, compact: arranged.compact, overflow, fits: arranged.fits };
}

export function layout(freeWidth, pills) {
  for (const compact of [false, true]) {
    const arranged = arrange(pills, compact, freeWidth);
    if (arranged.fits) return result(arranged, pills, []);
  }
  let live = pills;
  const removed = [];
  for (const kind of removalOrder(pills)) {
    removed.push(...live.filter((pill) => pill.kind === kind).map((pill) => pill.id));
    live = live.filter((pill) => pill.kind !== kind);
    const arranged = arrange(withMarker(live), true, freeWidth);
    if (arranged.fits) return result(arranged, pills, removed);
  }
  return result(arrange(withMarker(live), true, freeWidth), pills, removed);
}

export function sameStat(a, b) {
  if (a === null || b === null) return a === b;
  return a.files === b.files && a.added === b.added && a.removed === b.removed;
}

export function createChanges({
  exec,
  now = Date.now,
  gitStat = createGitStat({ exec, now }),
  ttl = REFRESH_MS,
}) {
  const state = { cwd: null, at: -Infinity, stat: null, pending: null, pendingCwd: null };

  const due = (cwd) => cwd !== state.cwd || now() - state.at >= ttl;

  async function load(cwd, maxAge) {
    const { at, stat } = await gitStat.stat(cwd, { maxAge });
    if (state.pendingCwd !== cwd) return false;
    const changed = !sameStat(stat, state.cwd === cwd ? state.stat : null) || state.cwd !== cwd;
    Object.assign(state, { cwd, at: Math.min(at, now()), stat });
    return changed;
  }

  return {
    due,
    current: () => state.stat,
    refresh(cwd, force = false) {
      if (!cwd) {
        const changed = state.stat !== null;
        Object.assign(state, {
          cwd: null,
          at: -Infinity,
          stat: null,
          pending: null,
          pendingCwd: null,
        });
        return Promise.resolve(changed);
      }
      if (state.pending !== null && state.pendingCwd === cwd) return state.pending;
      if (!force && !due(cwd)) return Promise.resolve(false);
      const pending = load(cwd, force ? 0 : ttl).finally(() => {
        if (state.pending === pending) Object.assign(state, { pending: null, pendingCwd: null });
      });
      Object.assign(state, { pending, pendingCwd: cwd });
      return pending;
    },
  };
}
