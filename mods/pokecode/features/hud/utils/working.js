import {
  DEFAULT_ID,
  harnessOf,
  harnessOfApp,
  harnessOfPane,
  harnessOfRecord,
  mascotIdOf,
} from "../../../shared/lib/harness/harness.js";
import { TEAM_IDS } from "../../../shared/lib/roster/teams.js";
import { mostUrgent } from "../../../shared/ui/mascot/mascot.model.js";

const WORKING = "working";
const BLOCKED = "blocked";

const WORKING_LABELS = Object.freeze({
  quiet: "all quiet",
  working: "working",
  helper: "helper",
  helpers: "helpers",
  needsOne: "needs you",
  needsMany: "need you",
});

const countWhere = (items, status) => items.filter((item) => item.status === status).length;

function harnessOfAgent(agent, harnesses) {
  const recorded = harnesses?.[agent.address];
  if (recorded) return recorded;
  const named = harnessOfApp(agent.app);
  if (named) return named.id;
  const pane = harnessOfPane(agent)?.id;
  return pane === DEFAULT_ID ? null : (pane ?? null);
}

function sessionsOf(agents, chats, harnesses) {
  const sessions = new Map();
  for (const agent of agents) {
    const id = harnessOfAgent(agent, harnesses);
    if (id) sessions.set(agent.address, { id, status: agent.status });
  }
  for (const chat of chats)
    sessions.set(chat.address, { id: harnessOfRecord(chat).id, status: chat.status });
  return [...sessions.values()];
}

function mascotsOf(sessions, helpers) {
  const busy = helpers
    .filter((helper) => helper.status === WORKING || helper.status === BLOCKED)
    .map((helper) => ({ id: harnessOfRecord(helper).id, status: helper.status }));
  const live = [...sessions, ...busy];
  if (!live.some((entry) => entry.id !== DEFAULT_ID && TEAM_IDS.includes(entry.id))) return null;
  return TEAM_IDS.filter((id) => live.some((entry) => entry.id === id)).map((id) => ({
    mascot: mascotIdOf(harnessOf(id)),
    status: mostUrgent(...live.filter((entry) => entry.id === id).map((entry) => entry.status)),
  }));
}

/**
 * @param {{
 *   agents?: { address: string, app: string | null, status: string, program?: { key?: string } }[],
 *   chats?: { address: string, status: string, harness?: string }[],
 *   helpers?: { status: string, harness?: string | null }[],
 *   harnesses?: Record<string, string>,
 * }} sources
 */
export function workingSummary({ agents = [], chats = [], helpers = [], harnesses }) {
  const live = sessionsOf(agents, chats, harnesses);
  const mascots = mascotsOf(live, helpers);
  return {
    working: countWhere(live, WORKING),
    blocked: countWhere(live, BLOCKED),
    helpers: countWhere(helpers, WORKING),
    ...(mascots && { mascots }),
  };
}

const PARTS = [
  ({ working }) => (working > 0 ? `${working} ${WORKING_LABELS.working}` : null),
  ({ helpers }) => {
    if (helpers === 0) return null;
    return `${helpers} ${helpers === 1 ? WORKING_LABELS.helper : WORKING_LABELS.helpers}`;
  },
  ({ blocked }) => {
    if (blocked === 0) return null;
    return `${blocked} ${blocked === 1 ? WORKING_LABELS.needsOne : WORKING_LABELS.needsMany}`;
  },
];

export function workingText(summary) {
  const parts = PARTS.map((part) => part(summary)).filter((text) => text !== null);
  if (parts.length === 0) return WORKING_LABELS.quiet;
  return parts.join(" · ");
}

export function compactCount({ working, blocked }) {
  if (working > 0) return String(working);
  if (blocked > 0) return String(blocked);
  return "";
}
