import { DEFAULT_ID } from "../harness/harness.js";
import { transcriptSession } from "./chat-names.js";
import { SOURCES } from "./claude-tabs.js";

const PENDING_MS = 5000;

const holds = (identity, session, harness) =>
  (identity.harness ?? DEFAULT_ID) === harness && (identity.session ?? identity.resume) === session;

const atShell = (identity, panes) =>
  identity.source !== SOURCES.intent &&
  panes.some((pane) => pane.terminal === identity.address && pane.program?.shell === true);

const spaceOf = (spaces, tab) =>
  spaces.find((space) => space.tabs.some((entry) => entry.id === tab))?.id ?? null;

export function openTabOf({ session, harness, resolved, intents, spaces, panes, now }) {
  for (const [tab, { identity }] of resolved) {
    if (!holds(identity, session, harness) || atShell(identity, panes)) continue;
    const space = spaceOf(spaces, tab);
    if (space !== null) return { tab, space };
  }
  const asked = intents.some(
    (intent) =>
      intent.resume === session &&
      now - intent.at < PENDING_MS &&
      (intent.tab === null || spaceOf(spaces, intent.tab) !== null)
  );
  return asked ? { pending: true } : null;
}

export function foldersOf({ session, harness, records }) {
  const folders = new Set();
  for (const record of records) {
    if ((record.harness ?? DEFAULT_ID) !== harness) continue;
    if ((record.session ?? transcriptSession(record.transcript)) !== session) continue;
    if (typeof record.cwd === "string" && record.cwd.startsWith("/")) folders.add(record.cwd);
  }
  return [...folders];
}
