import { spriteIn } from "../../shared/assets/assets.js";
import {
  DEFAULT_LIST_LIMIT,
  detailArgv,
  dexNo,
  listArgv,
  listLimitOf,
  mapDetail,
  mapList,
  reviewArgv,
  searchOf,
  SEARCHES,
  SECTIONS,
} from "./prs.js";
import { parseObject } from "./benchmodel.js";
import { readBenchText } from "./benchsettings.js";
import { speciesFor } from "./repos.js";

export const PAGES = [
  { id: "info", label: "INFO" },
  { id: "files", label: "FILES" },
  { id: "checks", label: "CHECKS" },
  { id: "reviews", label: "REVIEWS" },
];

export const POCKETS = [
  { id: SECTIONS[0], label: "Needs your review" },
  { id: SECTIONS[1], label: "Yours" },
];

/** @public */
export const DEFAULT_SETTINGS = {
  pokecodeDir: "mods/pokecode",
  repoSpecies: {},
  queries: SEARCHES,
  listLimit: DEFAULT_LIST_LIMIT,
  pollMs: 180000,
  detailCacheMs: 180000,
  errorBackoffMs: 600000,
  focusMinMs: 30000,
};

export const REVIEW_EVENTS = [
  { id: "COMMENT", label: "Comment" },
  { id: "APPROVE", label: "Approve" },
  { id: "REQUEST_CHANGES", label: "Request changes" },
];

export const OWN_REVIEW_NOTE =
  "You can't approve or request changes on your own pull request, so only a comment is available.";

const BODY_REQUIRED = {
  COMMENT: "Write a comment first.",
  REQUEST_CHANGES: "Explain the changes you want first.",
};
const REVIEW_REFUSED = "Review not sent: that review type is not available.";
const REVIEW_UNCONFIRMED = "Review not sent: GitHub did not confirm it.";
const GH_PREFIX = /^gh:\s*/i;

/** @public */
export const MIN_BAR = 0.04;
/** @public */
export const BODY_LIMIT = 8000;
/** @public */
export const DETAIL_CACHE_MAX = 20;
const GH_TIMEOUT_MS = 30000;
const ACCOUNT_ARGV = ["api", "user", "--jq", ".login"];

const ID_PATTERN = /^[A-Za-z0-9_=-]{1,200}$/;
const SPECIES_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const ACCOUNT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const URL_PATTERN = /^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?(?:[/?#][^\s\u0000-\u001f]*)?$/;
const CONTROL = /[\u0000-\u001f\u007f]/g;
const DETAIL_LIMIT = 160;

const FAILURE_PATTERNS = [
  {
    kind: "login",
    pattern:
      /gh auth login|not logged in|authentication required|http 401|bad credentials|requires authentication/i,
  },
  { kind: "rate", pattern: /rate.?limit|secondary rate|abuse detection/i },
  {
    kind: "offline",
    pattern:
      /error connecting|dial tcp|no such host|could not resolve|network is unreachable|i\/o timeout|timed out|timeout|offline/i,
  },
];

const FAILURE_CARDS = {
  login: { title: "GitHub is not signed in", command: "gh auth login" },
  rate: {
    title: "GitHub rate limit reached",
    command: "gh api rate_limit --jq .resources.graphql",
  },
  offline: { title: "GitHub cannot be reached", command: "gh auth status" },
  missing: { title: "The gh command is not installed", command: "brew install gh" },
  gone: { title: "This pull request is not available", command: "gh auth status" },
  failed: { title: "GitHub did not answer", command: "gh auth status" },
};

const CI_CHIPS = {
  SUCCESS: { label: "CI PASS", tone: "mint" },
  FAILURE: { label: "CI FAIL", tone: "red" },
  PENDING: { label: "CI PENDING", tone: "amber" },
};

const DECISION_CHIPS = {
  APPROVED: { label: "APPROVED", tone: "mint" },
  CHANGES_REQUESTED: { label: "CHANGES", tone: "red" },
  REVIEW_REQUIRED: { label: "REVIEW", tone: "amber" },
};

const REVIEW_CHIPS = {
  APPROVED: { label: "APPROVED", tone: "mint" },
  CHANGES_REQUESTED: { label: "CHANGES", tone: "red" },
  COMMENTED: { label: "COMMENTED", tone: "blue" },
  DISMISSED: { label: "DISMISSED", tone: "t3" },
  PENDING: { label: "PENDING", tone: "amber" },
};

export const DRAFT_CHIP = { label: "DRAFT", tone: "t3" };

export const CI_DOT_TONES = { SUCCESS: "mint", FAILURE: "red", PENDING: "amber", NONE: null };

export const CHECK_MARKS = {
  pass: { glyph: "check", tone: "mint" },
  fail: { glyph: "cross", tone: "red" },
  pending: { glyph: null, tone: "amber" },
};

export const LETTER_TONES = { M: "amber", A: "mint", D: "red", R: "cyan", C: "cyan", T: "amber" };

const AGO_STEPS = [
  { limit: 60, size: 1, unit: "s" },
  { limit: 3600, size: 60, unit: "m" },
  { limit: 86400, size: 3600, unit: "h" },
  { limit: 2592000, size: 86400, unit: "d" },
  { limit: Infinity, size: 2592000, unit: "mo" },
];

const LIST_KEYS = {
  up: "prev",
  down: "next",
  home: "first",
  end: "last",
  enter: "open",
  "[": "pocketPrev",
  "]": "pocketNext",
  r: "refresh",
  a: "attach",
};
const ENTRY_KEYS = {
  "[": "pagePrev",
  "]": "pageNext",
  enter: "open",
  escape: "back",
  r: "refresh",
};

function positive(value, fallback) {
  if (Number.isFinite(value) && value > 0) return value;
  return fallback;
}

function plain(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  return {};
}

function parseQueries(value) {
  const queries = plain(value);
  return Object.fromEntries(SECTIONS.map((name) => [name, searchOf(queries, name)]));
}

/** @public */
export function parseSettings(configText) {
  const config = plain(parseObject(configText));
  const github = plain(config.github);
  let pokecodeDir = DEFAULT_SETTINGS.pokecodeDir;
  if (typeof config.pokecodeDir === "string" && config.pokecodeDir !== "")
    pokecodeDir = config.pokecodeDir;
  return {
    pokecodeDir,
    repoSpecies: plain(config.repoSpecies),
    queries: parseQueries(github.queries),
    listLimit: listLimitOf(github.listLimit),
    pollMs: positive(github.pollMs, DEFAULT_SETTINGS.pollMs),
    detailCacheMs: positive(github.detailCacheMs, DEFAULT_SETTINGS.detailCacheMs),
    errorBackoffMs: positive(github.errorBackoffMs, DEFAULT_SETTINGS.errorBackoffMs),
    focusMinMs: DEFAULT_SETTINGS.focusMinMs,
  };
}

/** @public */
export function parseSpeciesIds(manifestText) {
  const species = parseObject(manifestText)?.species;
  if (!species || typeof species !== "object") return [];
  return Object.keys(species).filter((id) => SPECIES_PATTERN.test(id));
}

/** @public */
export function speciesIcon(settings, speciesIds, repoName) {
  const id = speciesFor({ name: repoName }, { repoSpecies: settings.repoSpecies }, speciesIds);
  if (id === null || !SPECIES_PATTERN.test(id)) return null;
  return spriteIn(settings.pokecodeDir, `${id}/icon@half.png`);
}

export function safeUrl(url) {
  if (typeof url !== "string" || url.length > 2000) return null;
  if (!URL_PATTERN.test(url)) return null;
  return url;
}

/** @public */
export function validId(id) {
  return typeof id === "string" && ID_PATTERN.test(id);
}

export function isOwnPull(info, account) {
  if (typeof account !== "string" || account === "") return false;
  return String(info?.author ?? "").toLowerCase() === account.toLowerCase();
}

export function reviewEventsFor(info, account) {
  if (isOwnPull(info, account)) return REVIEW_EVENTS.filter((event) => event.id === "COMMENT");
  return REVIEW_EVENTS;
}

export function reviewEventOf(info, account, wanted) {
  const events = reviewEventsFor(info, account);
  return events.find((event) => event.id === wanted) ?? events[0];
}

export function reviewProblem(event, body) {
  if (body !== "") return null;
  return BODY_REQUIRED[event] ?? null;
}

function reviewFailure(outcome) {
  const reason = cleanLine(outcome.reasons?.[0] ?? outcome.card.detail).replace(GH_PREFIX, "");
  if (reason === "") return `Review not sent: ${outcome.card.title}.`;
  return `Review not sent: ${reason}`;
}

/** @public */
export function validAccount(text) {
  const login = String(text ?? "").trim();
  if (!ACCOUNT_PATTERN.test(login)) return null;
  return login;
}

function cleanLine(text) {
  const line = String(text ?? "")
    .replace(CONTROL, " ")
    .split("\n")
    .map((part) => part.trim())
    .find((part) => part !== "");
  if (line === undefined) return "";
  return line.slice(0, DETAIL_LIMIT);
}

function failureKind(text) {
  return FAILURE_PATTERNS.find((entry) => entry.pattern.test(text))?.kind ?? "failed";
}

/** @public */
export function failureCard(text, kind = null) {
  const resolved = kind ?? failureKind(String(text ?? ""));
  const card = FAILURE_CARDS[resolved];
  return { kind: resolved, title: card.title, command: card.command, detail: cleanLine(text) };
}

function graphqlMessages(body) {
  const errors = Array.isArray(body?.errors) ? body.errors : [];
  const lines = errors.map((error) => `${error?.type ?? ""} ${error?.message ?? ""}`);
  if (typeof body?.message === "string") lines.push(body.message);
  return lines;
}

function onlyErrors(body) {
  if (!Array.isArray(body.errors) || body.errors.length === 0) return false;
  return !body.data;
}

/** @public */
export async function runGh(exec, argv) {
  let result;
  try {
    result = await exec("gh", argv, { timeout: GH_TIMEOUT_MS });
  } catch (error) {
    return { ok: false, card: failureCard(error?.message ?? "", "missing") };
  }
  const body = parseObject(result.stdout);
  if (result.code === 0 && body !== null && !onlyErrors(body)) return { ok: true, body };
  const lines = [result.stderr, ...graphqlMessages(body)];
  if (body === null) lines.push(result.stdout);
  const reasons = lines.filter((line) => typeof line === "string" && line.trim() !== "");
  return { ok: false, card: failureCard(reasons.join("\n")), reasons };
}

async function readOrNull(read, path) {
  try {
    return await read(path);
  } catch {
    return null;
  }
}

async function fetchAccount(exec) {
  try {
    const result = await exec("gh", ACCOUNT_ARGV, { timeout: GH_TIMEOUT_MS });
    if (result.code !== 0) return null;
    return validAccount(result.stdout);
  } catch {
    return null;
  }
}

/** @typedef {{ exec?: any, now?: () => number, settings?: any }} PullStoreOptions */
export class PullStore {
  /** @param {PullStoreOptions} [options] */
  constructor({ exec, now = Date.now, settings = DEFAULT_SETTINGS } = {}) {
    this.exec = exec;
    this.now = now;
    this.settings = settings;
    this.speciesIds = [];
    this.rows = [];
    this.loaded = false;
    this.loading = false;
    this.error = null;
    this.refreshedAt = 0;
    this.errorAt = 0;
    this.account = null;
    this.accountFlight = null;
    this.listFlight = null;
    this.assetsFlight = null;
    this.details = new Map();
    this.detailFlights = new Map();
  }

  configure(settings, speciesIds) {
    this.settings = settings;
    this.speciesIds = speciesIds;
  }

  loadAssets(read, root) {
    this.assetsFlight ??= this.readAssets(read, root);
    return this.assetsFlight;
  }

  async readAssets(read, root) {
    const settings = parseSettings(await readBenchText(read, root));
    const manifest = await readOrNull(
      read,
      spriteIn(`${root}/${settings.pokecodeDir}`, "manifest.json")
    );
    this.configure(settings, parseSpeciesIds(manifest));
  }

  snapshot() {
    return {
      rows: this.rows,
      loaded: this.loaded,
      loading: this.loading,
      error: this.error,
      refreshedAt: this.refreshedAt,
      account: this.account,
    };
  }

  iconOf(repoName) {
    return speciesIcon(this.settings, this.speciesIds, repoName);
  }

  nextAt() {
    if (this.error !== null) return this.errorAt + this.settings.errorBackoffMs;
    if (this.refreshedAt === 0) return 0;
    return this.refreshedAt + this.settings.pollMs;
  }

  due(visible) {
    return visible && this.listFlight === null && this.now() >= this.nextAt();
  }

  dueOnFocus(visible) {
    if (!visible || this.listFlight !== null) return false;
    if (this.error !== null || this.refreshedAt === 0) return true;
    return this.now() - this.refreshedAt >= this.settings.focusMinMs;
  }

  refresh() {
    if (this.listFlight !== null) return this.listFlight;
    this.loading = true;
    this.listFlight = this.fetchList().finally(() => {
      this.loading = false;
      this.listFlight = null;
    });
    return this.listFlight;
  }

  async fetchList() {
    const outcome = await runGh(this.exec, listArgv(this.settings));
    if (!outcome.ok) {
      this.error = outcome.card;
      this.errorAt = this.now();
      return this.snapshot();
    }
    this.rows = mapList(outcome.body);
    this.error = null;
    this.errorAt = 0;
    this.refreshedAt = this.now();
    this.loaded = true;
    await this.ensureAccount();
    return this.snapshot();
  }

  async ensureAccount() {
    if (this.account !== null) return this.account;
    this.accountFlight ??= fetchAccount(this.exec).finally(() => {
      this.accountFlight = null;
    });
    this.account = await this.accountFlight;
    return this.account;
  }

  peekDetail(id) {
    return this.details.get(id)?.value ?? null;
  }

  async detail(id, force = false) {
    if (!validId(id)) return { ok: false, card: failureCard("", "gone") };
    const cached = this.details.get(id);
    if (!force && cached && this.now() - cached.at < this.settings.detailCacheMs)
      return cached.value;
    if (this.detailFlights.has(id)) return this.detailFlights.get(id);
    const flight = this.fetchDetail(id).finally(() => this.detailFlights.delete(id));
    this.detailFlights.set(id, flight);
    return flight;
  }

  async fetchDetail(id) {
    const outcome = await runGh(this.exec, detailArgv(id));
    if (!outcome.ok) return outcome;
    const detail = this.mapped(outcome.body);
    if (detail === null) return { ok: false, card: failureCard("", "failed") };
    if (detail.info === null) return { ok: false, card: failureCard("", "gone") };
    const value = { ok: true, detail };
    this.remember(id, value);
    return value;
  }

  mapped(body) {
    try {
      return mapDetail(body);
    } catch {
      return null;
    }
  }

  async submitReview(id, event, body) {
    if (!validId(id) || !REVIEW_EVENTS.some((entry) => entry.id === event))
      return { ok: false, message: REVIEW_REFUSED };
    const outcome = await runGh(this.exec, reviewArgv(id, event, body));
    if (!outcome.ok) return { ok: false, message: reviewFailure(outcome) };
    if (!outcome.body.data?.addPullRequestReview?.pullRequestReview)
      return { ok: false, message: REVIEW_UNCONFIRMED };
    this.details.delete(id);
    return { ok: true, message: "" };
  }

  remember(id, value) {
    this.details.delete(id);
    this.details.set(id, { at: this.now(), value });
    while (this.details.size > DETAIL_CACHE_MAX)
      this.details.delete(this.details.keys().next().value);
  }
}

export function rowsFor(rows, section) {
  return rows.filter((row) => row.section === section);
}

export function openingPocket(rows, current) {
  if (rowsFor(rows, current).length > 0) return current;
  return POCKETS.find((pocket) => rowsFor(rows, pocket.id).length > 0)?.id ?? current;
}

export function pocketItems(rows) {
  return POCKETS.map((pocket) => ({
    id: pocket.id,
    label: pocket.label,
    count: rowsFor(rows, pocket.id).length,
  }));
}

export function scaleOf(rows, info = null) {
  const all = info === null ? rows : [...rows, info];
  return {
    files: Math.max(0, ...all.map((row) => row.changedFiles)),
    additions: Math.max(0, ...all.map((row) => row.additions)),
    deletions: Math.max(0, ...all.map((row) => row.deletions)),
  };
}

/** @public */
export function barRatio(value, max) {
  if (!(value > 0) || !(max > 0)) return 0;
  return Math.min(1, Math.max(MIN_BAR, value / max));
}

export function statBars(info, scale) {
  return [
    {
      id: "files",
      label: "Files",
      value: info.changedFiles,
      ratio: barRatio(info.changedFiles, scale.files),
      strip: "blue",
    },
    {
      id: "added",
      label: "Added",
      value: info.additions,
      ratio: barRatio(info.additions, scale.additions),
      strip: "green",
    },
    {
      id: "removed",
      label: "Removed",
      value: info.deletions,
      ratio: barRatio(info.deletions, scale.deletions),
      strip: "red",
    },
  ];
}

export function chipsOf(info) {
  const chips = [];
  if (info.draft) chips.push(DRAFT_CHIP);
  const ci = CI_CHIPS[info.ci];
  if (ci) chips.push(ci);
  const decision = DECISION_CHIPS[info.decision];
  if (decision) chips.push(decision);
  return chips;
}

export function reviewChip(state) {
  return REVIEW_CHIPS[state] ?? { label: String(state ?? "").replace(/_/g, " "), tone: "t3" };
}

export function initialsOf(name) {
  const parts = String(name ?? "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter((part) => part !== "");
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function ago(iso, now) {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return "";
  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  if (seconds < 5) return "now";
  const step = AGO_STEPS.find((entry) => seconds < entry.limit);
  return `${Math.floor(seconds / step.size)}${step.unit}`;
}

function refreshLabel(at, now) {
  if (!(at > 0)) return "not refreshed yet";
  const label = ago(new Date(at).toISOString(), now);
  if (label === "now") return "updated just now";
  return `updated ${label} ago`;
}

export function statusLine(snapshot, now) {
  const refreshed = refreshLabel(snapshot.refreshedAt, now);
  if (snapshot.account === null) return refreshed;
  return `@${snapshot.account} · ${refreshed}`;
}

function moveIndex(index, delta, count) {
  if (count <= 0) return -1;
  if (index < 0) {
    if (delta < 0) return count - 1;
    return 0;
  }
  return Math.min(count - 1, Math.max(0, index + delta));
}

export function cycle(index, delta, count) {
  return (((index + delta) % count) + count) % count;
}

export function selectionAfter(rows, selectedId, action) {
  const index = rows.findIndex((row) => row.id === selectedId);
  const deltas = { prev: -1, next: 1 };
  if (action === "first") return rows[0]?.id ?? null;
  if (action === "last") return rows[rows.length - 1]?.id ?? null;
  return rows[moveIndex(index, deltas[action], rows.length)]?.id ?? null;
}

function plainKey(event) {
  const modifiers = event?.modifiers ?? {};
  return !(modifiers.control || modifiers.alt || modifiers.platform);
}

function lookup(table, key) {
  if (typeof key !== "string" || !Object.hasOwn(table, key)) return null;
  return table[key];
}

export function listAction(event) {
  if (event?.keystroke === "cmd-c") return "copy";
  if (!plainKey(event)) return null;
  return lookup(LIST_KEYS, event.key);
}

export function entryAction(event) {
  if (event?.keystroke === "cmd-c") return "copy";
  if (!plainKey(event)) return null;
  return lookup(ENTRY_KEYS, event.key);
}

export function prRequest(row, preview) {
  const request = { kind: "pr", path: `${row.repo}#${row.number}`, rev: row.id };
  if (preview) request.preview = true;
  return request;
}

export function requestOf(props) {
  const request = props?.request;
  if (request && typeof request === "object") return request;
  return plain(props);
}

export function headOf(request, rows, detailValue) {
  const info = detailValue?.ok ? detailValue.detail.info : null;
  if (info !== null && info !== undefined) return info;
  const row = rows.find((entry) => entry.id === request.rev);
  if (row) return row;
  const [repo = "", number = ""] = String(request.path ?? "").split("#");
  const parsed = Number(number);
  return {
    id: request.rev ?? "",
    repo,
    number: parsed,
    dexNo: dexNo(parsed),
    title: "",
    url: "",
    draft: false,
    ci: "NONE",
    decision: null,
    requested: [],
    updatedAt: "",
    additions: 0,
    deletions: 0,
    changedFiles: 0,
  };
}

export function bodyText(body) {
  const text = String(body ?? "").trim();
  if (text.length <= BODY_LIMIT) return text;
  return `${text.slice(0, BODY_LIMIT)}\n\n…`;
}

export function truncatedFiles(info, files) {
  if (!(info.changedFiles > files.length)) return null;
  return `Showing the first ${files.length} of ${info.changedFiles} files`;
}
