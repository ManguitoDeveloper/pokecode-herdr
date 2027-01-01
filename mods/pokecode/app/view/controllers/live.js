/** @import PokeCodeView from "../view.js" */
import { agents, panes, spaces, terminals } from "herdr";
import { clock } from "../../../features/field/utils/callout.js";
import { harnessOfPane } from "../../../shared/lib/harness/harness.js";
import { harnessField, heldBy } from "../../../shared/lib/sessions/claude-tabs.js";
import { markAgents } from "../../../shared/utils/waiting.js";
import { expired, replaced } from "../utils/expiry.js";
import { DONE_LINGER_MS, OUTSIDE } from "../view.constants.js";
import { liveKeys, plainTabIds } from "./field-tab.js";

/** @param {PokeCodeView} view */
function shown(view, e, now, live, chats) {
  if (e.terminal && !live.has(e.terminal) && !chats.has(e.terminal)) return false;
  if (e.stopped) return false;
  const done = e.status === "done";
  if (done && now - (e.ended ?? 0) > DONE_LINGER_MS) return false;
  return done || !(expired(now, e) || replaced(now, e, view.entries));
}

/** @param {PokeCodeView} view */
function helperOf(view, e, now) {
  const done = e.status === "done";
  return {
    key: `${e.session}-${e.id}`,
    session: e.session,
    agent: e.id,
    transcript: e.transcript ?? null,
    cwd: e.cwd ?? null,
    lead: e.terminal ?? OUTSIDE,
    type: e.type,
    harness: e.harness ?? null,
    text: e.description,
    status: done ? "done" : "working",
    time: clock(done ? (e.ended ?? now) - (e.started ?? now) : now - (e.started ?? now)),
    started: e.started ?? 0,
    ended: done ? e.ended : null,
    model: e.model,
    effort: e.effort,
    output: e.output,
    line: e.line,
    project: view.projects.label(e.cwd),
    touch: done ? null : (e.touch ?? null),
  };
}

/** @param {PokeCodeView} view */
function terminalHelper(view, t) {
  const pane = panes().find((entry) => entry.terminal === t.address);
  const harness = view.harnessFiles?.get(t.address)?.harness ?? harnessOfPane(pane)?.id;
  return {
    ...harnessField(harness),
    key: `terminal-${t.address}`,
    lead: t.parent,
    type: t.labels.role,
    text: t.name ?? t.address,
    status: t.status === "working" ? "working" : (t.status ?? "idle"),
    time: "",
    started: 0,
    terminal: t.address,
  };
}

/** @param {PokeCodeView} view */
export function helpers(view) {
  const now = view.clock.now();
  const live = new Map(terminals().map((t) => [t.address, t]));
  const chats = view.pc?.leadIds() ?? new Set();
  const out = [];
  for (const e of view.entries) {
    if (shown(view, e, now, live, chats)) out.push(helperOf(view, e, now));
  }
  for (const t of live.values()) {
    const role = t.labels?.role;
    if (!role || !t.parent || t.state !== "live") continue;
    out.push(terminalHelper(view, t));
  }
  return out.sort((a, b) => a.started - b.started);
}

/** @param {PokeCodeView} view */
export function listed(view) {
  return markAgents([...agents(), ...(view.pc?.chatLeads() ?? [])], view.pc?.held?.waiting);
}

/** @param {PokeCodeView} view */
export function fieldTab(view) {
  return view.fieldTabs.pick(
    spaces(),
    plainTabIds(
      spaces(),
      panes(),
      view.leadFiles,
      heldBy(view.pc?.sticky ?? new Map(), { files: view.harnessFiles })
    )
  );
}

/** @param {PokeCodeView} view */
export function fieldLive(view) {
  return liveKeys(spaces(), view.fieldTabs.held());
}
