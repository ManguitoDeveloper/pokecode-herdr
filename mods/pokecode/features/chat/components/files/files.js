import { attempt, gate, parseStat, statArgv } from "../../../composer/components/attach/attach.js";
import {
  fileCard,
  homeRelative,
  parentLabel,
  refSignature,
  replyRefs,
  toolRefs,
  userRefs,
} from "./files.model.js";

export const CONCURRENCY = 3;
export const MAX_REMEMBERED = 800;

const NO_REFS = Object.freeze({ refs: [], extra: 0 });
const REFS_BY_TYPE = Object.freeze({ user: userRefs, tool: toolRefs, text: replyRefs });

function kindOf(result) {
  const stat = parseStat(result?.stdout);
  if (stat === null) return "missing";
  if (stat.folder) return "folder";
  if (stat.regular) return "file";
  return "missing";
}

function trimmed(map) {
  if (map.size <= MAX_REMEMBERED) return;
  for (const key of [...map.keys()].slice(0, map.size - MAX_REMEMBERED)) map.delete(key);
}

export function createChatFiles({ exec, home, onChange, reveal }) {
  const states = new Map();
  const inflight = new Map();
  const plans = new Map();
  const limited = gate(CONCURRENCY);

  function probe(path, fresh = false) {
    const known = states.get(path);
    if (!fresh && known !== undefined && known !== "pending") return Promise.resolve(known);
    if (inflight.has(path)) return inflight.get(path);
    if (known === undefined) states.set(path, "pending");
    const run = limited(async () => kindOf(await attempt(exec, statArgv(path))))
      .catch(() => "missing")
      .then((state) => {
        states.set(path, state);
        inflight.delete(path);
        trimmed(states);
        onChange();
        return state;
      });
    inflight.set(path, run);
    return run;
  }

  async function settle(entry) {
    for (const path of [entry.path, ...entry.alts]) {
      if ((await probe(path)) !== "missing") return;
    }
  }

  function touch(path, state) {
    states.delete(path);
    states.set(path, state);
  }

  function look(entry) {
    for (const path of [entry.path, ...entry.alts]) {
      const state = states.get(path);
      if (state === undefined || state === "pending") return { path, state: "pending" };
      touch(path, state);
      if (state !== "missing") return { path, state };
    }
    return { path: entry.path, state: "missing" };
  }

  function ensure(entry) {
    const found = look(entry);
    if (found.state === "pending" && !inflight.has(found.path)) settle(entry);
  }

  function forgetMissing(refs) {
    for (const entry of refs) {
      for (const path of [entry.path, ...entry.alts]) {
        if (states.get(path) === "missing") states.delete(path);
      }
    }
  }

  function planOf(item, request) {
    const sig = `${refSignature(item, request.roots)}|${request.cwd}`;
    const known = plans.get(item.id);
    if (known?.sig === sig) return known;
    const ctx = { home, cwd: request.cwd, roots: request.roots };
    const build = REFS_BY_TYPE[item.type];
    const found = build === undefined ? NO_REFS : build(item, ctx);
    const plan = { sig, cwd: request.cwd, ...found };
    if (known !== undefined) forgetMissing(plan.refs);
    plans.set(item.id, plan);
    trimmed(plans);
    return plan;
  }

  function sync(request) {
    for (const item of request.items) {
      if (REFS_BY_TYPE[item.type] === undefined) continue;
      for (const entry of planOf(item, request).refs) ensure(entry);
    }
  }

  function cardsOf(item) {
    const plan = plans.get(item.id);
    if (plan === undefined || plan.refs.length === 0) return null;
    const cards = [];
    const dropped = [];
    plan.refs.forEach((entry, at) => {
      const card = fileCard(entry, look(entry), {
        id: `${item.id}:file:${at}`,
        home,
        cwd: plan.cwd,
      });
      if (card === null) return;
      cards.push(card);
      if (entry.source === "mention") dropped.push(entry.raw);
    });
    if (cards.length === 0) return null;
    return { cards, extra: plan.extra, dropped };
  }

  function describe(item, path) {
    const cwd = plans.get(item.id)?.cwd ?? null;
    return { parent: parentLabel(path, { home, cwd }), tip: homeRelative(path, home) };
  }

  async function open(card) {
    const state = await probe(card.path, true);
    if (state === "missing") return;
    reveal({ path: card.path, folder: state === "folder", line: card.line ?? null });
  }

  return { sync, cardsOf, describe, open };
}
