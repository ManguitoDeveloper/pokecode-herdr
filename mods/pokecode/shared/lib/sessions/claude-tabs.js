import { DEFAULT_ID, harnessOf, harnessOfArgv, harnessOfPane } from "../harness/harness.js";
import { transcriptSession } from "./chat-names.js";

export const INTENT_TTL_MS = 60000;
export const LOST_MS = 1500;
export const SHELL_GRACE_MS = 2000;
export const SOURCES = Object.freeze({
  registry: "registry",
  hook: "hook",
  intent: "intent",
  program: "program",
});

export function sessionArgv(argv) {
  if (!Array.isArray(argv)) return null;
  const harness = harnessOfArgv(argv);
  if (harness === null || (argv.length !== 1 && argv[1] !== harness.resume?.flag)) return null;
  return harness.id;
}

function resumedBy(harness, argv) {
  if (harness === DEFAULT_ID || argv.length < 2) return {};
  return { resume: argv[2] };
}

export function harnessField(id) {
  if (!id || id === DEFAULT_ID) return {};
  return { harness: id };
}

function terminalPanes(panes, tab) {
  return panes.filter((pane) => pane.tab === tab && pane.terminal && pane.mod === undefined);
}

function tabsOf(spaces, id) {
  const wanted = id === null ? spaces : spaces.filter((space) => space.id === id);
  return wanted.flatMap((space) => space.tabs);
}

export function newIntent({ args, spaces, now, newSpace = false }) {
  const harness = sessionArgv(args?.argv);
  if (harness === null) return null;
  const space = newSpace ? null : (args.space ?? spaces.find((entry) => entry.active)?.id ?? null);
  if (space === null && !newSpace) return null;
  const known = tabsOf(spaces, space).map((tab) => tab.id);
  const name = (newSpace ? args.tab : args.name) ?? null;
  const resumed = resumedBy(harness, args.argv);
  return { space, name, known, at: now, tab: null, ...harnessField(harness), ...resumed };
}

function newTabs(intent, tabs, taken) {
  if (intent.name === null) return [];
  const known = new Set(intent.known);
  const named = tabs.filter(
    (tab) => !known.has(tab.id) && !taken.has(tab.id) && tab.name === intent.name
  );
  return named.map((tab) => tab.id);
}

const sharesName = (intent, others) =>
  others.some(
    (other) =>
      other !== intent &&
      other.tab === null &&
      other.space === intent.space &&
      other.name === intent.name
  );

function boundTo(intent, found) {
  const next = { ...intent, tab: found.at(-1) };
  if (intent.crowded || found.length > 1) delete next.resume;
  return next;
}

export function provenTabs(resolved) {
  return new Set(
    [...resolved].filter(([, entry]) => entry.identity.session !== null).map(([tab]) => tab)
  );
}

export function bindIntents(intents, spaces, now, proven = new Set()) {
  const live = intents.filter(
    (intent) => now - intent.at < INTENT_TTL_MS && !proven.has(intent.tab)
  );
  const taken = new Set(live.filter((intent) => intent.tab !== null).map((intent) => intent.tab));
  const marked = live.map((intent) =>
    intent.tab === null && sharesName(intent, live) ? { ...intent, crowded: true } : intent
  );
  return marked.map((intent) => {
    if (intent.tab !== null) return intent;
    const found = newTabs(intent, tabsOf(spaces, intent.space), taken);
    if (found.length === 0) return intent;
    taken.add(found.at(-1));
    return boundTo(intent, found);
  });
}

const atShell = (pane, since, now) => pane.program?.shell === true && now - since >= SHELL_GRACE_MS;

const runsOther = (pane, since, now, harness = DEFAULT_ID) => {
  const key = pane.program?.key;
  if (key === undefined || harnessOf(harness).programKeys.includes(key)) return false;
  return now - since >= SHELL_GRACE_MS;
};

function registryHint(pane, claude, now) {
  const found = claude.files.get(pane.terminal);
  if (found === undefined || (!found.harness && atShell(pane, found.startedAt ?? 0, now)))
    return null;
  return {
    address: pane.terminal,
    session: found.session,
    transcript: found.transcript,
    cwd: found.cwd,
    source: SOURCES.registry,
    ...harnessField(found.harness),
  };
}

function hookHint(pane, files, claude) {
  const file = files.get(pane.terminal);
  if (file === undefined) return null;
  if (claude.scanned && harnessOfPane(pane)?.id !== (file.harness ?? DEFAULT_ID)) return null;
  return {
    address: pane.terminal,
    session: transcriptSession(file.transcript),
    transcript: file.transcript,
    cwd: file.cwd,
    source: SOURCES.hook,
    ...harnessField(file.harness),
  };
}

function intentHint(panes, tab, intents, now) {
  const intent = intents.find((entry) => entry.tab === tab);
  const pane = panes[0];
  if (
    intent === undefined ||
    pane === undefined ||
    atShell(pane, intent.at, now) ||
    runsOther(pane, intent.at, now, intent.harness)
  )
    return null;
  return {
    address: pane.terminal,
    session: null,
    transcript: null,
    cwd: pane.cwd ?? null,
    source: SOURCES.intent,
    ...harnessField(intent.harness),
    ...(intent.resume && { resume: intent.resume }),
  };
}

function programHint(panes) {
  const sessions = panes.filter((candidate) => harnessOfPane(candidate) !== null);
  const claude = sessions.find((candidate) => harnessOfPane(candidate).id === DEFAULT_ID);
  const pane = claude ?? sessions[0];
  if (pane === undefined) return null;
  return {
    address: pane.terminal,
    session: null,
    transcript: null,
    cwd: pane.cwd ?? null,
    source: SOURCES.program,
    ...harnessField(harnessOfPane(pane).id),
  };
}

export function proofOf({ tab, panes, files, claude, intents, now }) {
  const own = terminalPanes(panes, tab);
  for (const pane of own) {
    const found = registryHint(pane, claude, now);
    if (found !== null) return found;
  }
  for (const pane of own) {
    const found = hookHint(pane, files, claude);
    if (found !== null) return found;
  }
  return intentHint(own, tab, intents, now) ?? programHint(own);
}

const STRONG = new Set([SOURCES.registry, SOURCES.hook]);

function merged(held, proof) {
  const sameTerminal = held.address === proof.address;
  if (!sameTerminal) return STRONG.has(proof.source) ? proof : held;
  if (held.harness !== proof.harness) return proof;
  if (proof.session === null) return { ...held, cwd: proof.cwd ?? held.cwd };
  if (held.session !== null && held.session !== proof.session) return proof;
  return { ...proof, transcript: proof.transcript ?? held.transcript };
}

const couldRun = (program, harness) => {
  if (program?.shell === true) return false;
  return program?.key === undefined || harnessOf(harness).programKeys.includes(program.key);
};

const ended = ({ address, harness }, pane, claude) =>
  !claude.files.has(address) && !couldRun(pane.program, harness);

function settled(entry, proof, panes, claude, now) {
  if (proof !== null) return { identity: merged(entry.identity, proof), lostAt: null };
  const pane = panes.find((candidate) => candidate.terminal === entry.identity.address);
  if (pane === undefined) return null;
  if (!ended(entry.identity, pane, claude)) return { identity: entry.identity, lostAt: null };
  const lostAt = entry.lostAt ?? now;
  if (now - lostAt >= LOST_MS) return null;
  return { identity: entry.identity, lostAt };
}

function entryFor(held, proof, panes, claude, now) {
  if (held !== undefined) return settled(held, proof, panes, claude, now);
  if (proof === null) return null;
  return { identity: proof, lostAt: null };
}

function markUsed(entry, tab) {
  if (entry.identity.source !== SOURCES.intent || !tab.working_since) return entry;
  return { ...entry, identity: { ...entry.identity, used: true } };
}

export function resolveTabs({ tabs, panes, files, claude, intents, previous, now }) {
  const next = new Map();
  for (const tab of tabs) {
    const proof = proofOf({ tab: tab.id, panes, files, claude, intents, now });
    const own = terminalPanes(panes, tab.id);
    const entry = entryFor(previous.get(tab.id), proof, own, claude, now);
    if (entry !== null) next.set(tab.id, markUsed(entry, tab));
  }
  return next;
}

export function claudeAddresses(resolved) {
  return new Set([...resolved.values()].map((entry) => entry.identity.address));
}

export function heldBy(resolved, claude) {
  const guests = [...(claude?.files ?? [])]
    .filter(([, record]) => record.harness)
    .map(([address]) => address);
  return new Set([...claudeAddresses(resolved), ...guests]);
}

export function identityKey(identity) {
  if (identity === null || identity === undefined) return null;
  return [identity.address, identity.session, identity.transcript, identity.cwd, identity.source];
}
