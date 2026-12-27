import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { inFont } from "../../../../shared/ui/bands.js";

export const SLASH_CAP = 400;

const LINE_TOKEN = /(?:^|\n)[ \t]*\/([^\s/]*)$/;
const WORD_BREAK = /[-_:./\s]/;
const PROJECT_MARK = /\s+\((project|user)\)$/;
const SYNC_MARK = /\s+\(claude\.ai sync\)$/;
const PLUGIN_MARK = /^\(([^)\s]+)\)\s+/;
const WORKFLOW_MARK = /^\[dynamic workflow\]\s+/;
const MCP_PREFIX = "mcp__";
const ALIAS_STEP = 0.5;
const DESCRIPTION_TIER = 4;
const DESCRIPTION_MIN = 2;

export const SOURCE_TAGS = {
  builtin: "Built-in",
  project: "Project",
  user: "User",
  plugin: "Plugin",
  skill: "Skill",
};

const normalized = new WeakMap();
let lastRows = { items: null, query: null, rows: null };

export function slashTrigger(text, caret) {
  if (typeof text !== "string") return null;
  const end = caret ?? text.length;
  const found = LINE_TOKEN.exec(text.slice(0, end));
  if (found === null) return null;
  return { kind: "slash", query: found[1], from: end - found[1].length - 1, to: end };
}

function marked(description) {
  const mark = PROJECT_MARK.exec(description);
  if (mark) return { text: description.replace(PROJECT_MARK, ""), origin: mark[1] };
  if (SYNC_MARK.test(description))
    return { text: description.replace(SYNC_MARK, ""), origin: "skill" };
  const plugin = PLUGIN_MARK.exec(description);
  if (plugin) return { text: description.replace(PLUGIN_MARK, ""), origin: "plugin" };
  return { text: description, origin: null };
}

function originOf(command, mark) {
  if (Object.hasOwn(SOURCE_TAGS, command.origin)) return command.origin;
  if (command.builtin === true) return "builtin";
  if (mark.origin !== null) return mark.origin;
  if (command.name.startsWith(MCP_PREFIX)) return "plugin";
  return "skill";
}

function commandOf(command) {
  const mark = marked(String(command.description ?? ""));
  return {
    name: command.name,
    description: mark.text.replace(WORKFLOW_MARK, ""),
    argumentHint: command.argumentHint ?? "",
    aliases: Array.isArray(command.aliases) ? command.aliases : [],
    origin: originOf(command, mark),
  };
}

export function slashCommands(list) {
  if (!Array.isArray(list)) return [];
  const known = normalized.get(list);
  if (known) return known;
  const commands = list
    .filter((command) => typeof command?.name === "string" && command.name !== "")
    .map(commandOf);
  normalized.set(list, commands);
  return commands;
}

function wordStart(hay, needle) {
  let at = hay.indexOf(needle);
  while (at > 0 && !WORD_BREAK.test(hay[at - 1])) at = hay.indexOf(needle, at + 1);
  return at;
}

function scatter(hay, needle) {
  const marks = [];
  let from = 0;
  for (const char of needle) {
    const at = hay.indexOf(char, from);
    if (at === -1) return null;
    const last = marks[marks.length - 1];
    if (last && last[1] === at) last[1] = at + 1;
    else marks.push([at, at + 1]);
    from = at + 1;
  }
  return marks;
}

export function matchName(name, query) {
  const needle = query.toLowerCase();
  const hay = name.toLowerCase();
  if (needle === "") return { tier: 0, marks: [] };
  if (hay.startsWith(needle)) return { tier: 0, marks: [[0, needle.length]] };
  const start = wordStart(hay, needle);
  if (start > 0) return { tier: 1, marks: [[start, start + needle.length]] };
  const inside = hay.indexOf(needle);
  if (inside > 0) return { tier: 2, marks: [[inside, inside + needle.length]] };
  const marks = scatter(hay, needle);
  if (marks === null) return null;
  return { tier: 3, marks };
}

function matchAlias(aliases, query) {
  const found = aliases.map((alias) => matchName(alias, query)).filter((match) => match !== null);
  if (found.length === 0) return null;
  return { tier: Math.min(...found.map((match) => match.tier)) + ALIAS_STEP, marks: [] };
}

function matchDescription(description, query) {
  if (query.length < DESCRIPTION_MIN) return null;
  if (wordStart(description.toLowerCase(), query.toLowerCase()) === -1) return null;
  return { tier: DESCRIPTION_TIER, marks: [] };
}

function matchCommand(command, query) {
  if (query === "") return { tier: 0, marks: [] };
  return (
    matchName(command.name, query) ??
    matchAlias(command.aliases, query) ??
    matchDescription(command.description, query)
  );
}

export function runsOf(label, marks) {
  const runs = [];
  let at = 0;
  for (const [from, to] of marks) {
    if (from > at) runs.push({ text: label.slice(at, from), hit: false });
    runs.push({ text: label.slice(from, to), hit: true });
    at = to;
  }
  if (at < label.length) runs.push({ text: label.slice(at), hit: false });
  return runs;
}

function runsFor(label, marks) {
  if (marks.length === 0) return null;
  return runsOf(
    label,
    marks.map(([from, to]) => [from + 1, to + 1])
  );
}

function rowOf(command, marks) {
  const label = `/${command.name}`;
  return {
    key: `${command.name}:${command.origin}`,
    label,
    detail: [command.argumentHint, command.description].filter(Boolean).join("  "),
    tag: command.origin,
    tone: "plain",
    runs: runsFor(label, marks),
    source: command,
  };
}

function ranked(commands, query) {
  const entries = commands
    .map((command, order) => ({ command, order, match: matchCommand(command, query) }))
    .filter((entry) => entry.match !== null);
  if (query === "") return entries;
  return entries.sort(
    (a, b) =>
      a.match.tier - b.match.tier ||
      a.command.name.length - b.command.name.length ||
      a.order - b.order
  );
}

export function slashRows(items, query) {
  const needle = (query ?? "").trim();
  if (lastRows.items === items && lastRows.query === needle) return lastRows.rows;
  const rows = ranked(items ?? [], needle)
    .slice(0, SLASH_CAP)
    .map((entry) => rowOf(entry.command, entry.match.marks));
  lastRows = { items, query: needle, rows };
  return rows;
}

export function runsCell(runs, spec, paint) {
  const parts = runs.map((run) =>
    inFont(div(), paint.fonts[spec.font])
      .text_size(spec.size)
      .text_color(run.hit ? paint.t.blue : spec.color)
      .when(run.hit, (el) => el.font_weight(700))
      .child(run.text)
  );
  return h_flex().flex_none().items_center().whitespace_nowrap().children(parts);
}
