import { PLACEHOLDER_NAME } from "../../../shared/lib/roster/species.js";
import { kindOfHelper } from "../../../shared/lib/roster/teams.js";
import { BUBBLE_FADE_MS, bubbleOpacity, firstLine, lineMs } from "./callout.js";

export const TALK_MAX = 240;
export const TALK_CHARS = 32;
export const LAUNCH = "launch";
const REPLY = "reply";
const GONE = "-";

export function readSay(data) {
  if (
    !data ||
    typeof data.agent === "string" ||
    typeof data.terminal !== "string" ||
    typeof data.text !== "string" ||
    !(data.at > 0)
  )
    return null;
  return {
    terminal: data.terminal,
    text: data.text,
    at: data.at,
    kind: data.kind === LAUNCH ? LAUNCH : REPLY,
    type: typeof data.type === "string" ? data.type : null,
    ...(typeof data.harness === "string" && { harness: data.harness }),
  };
}

export function collectSays(list) {
  const says = new Map();
  for (const data of list) {
    const say = readSay(data);
    if (!say) continue;
    const known = says.get(say.terminal);
    if (!known || say.at > known.at) says.set(say.terminal, say);
  }
  return says;
}

export function speciesOfKind(kinds, manifest, type, harness) {
  const kind = kindOfHelper(kinds, harness, type);
  if (!kind || kind.id === null) return PLACEHOLDER_NAME;
  return manifest?.species?.[kind.id]?.name ?? PLACEHOLDER_NAME;
}

export function goLine(species, description) {
  return firstLine(`Go, ${species}! ${description ?? ""}`, TALK_MAX);
}

export function sayLine(say, species) {
  if (say.kind === LAUNCH) return goLine(species, say.text);
  return firstLine(say.text, TALK_MAX);
}

export function talkOf(says, key, now) {
  const say = says.get(key);
  if (!say) return null;
  const ms = lineMs(say.kind);
  if (now - say.at >= ms + BUBBLE_FADE_MS) return null;
  return { say, at: say.at, ms };
}

export function talkPulse(says, now) {
  return [...says.keys()]
    .map((key) => {
      const found = talkOf(says, key, now);
      return found === null ? GONE : bubbleOpacity(found, now);
    })
    .join("");
}

export function newestTalk(says, keys, now) {
  let best = null;
  for (const key of keys) {
    const found = talkOf(says, key, now);
    if (found !== null && (best === null || found.at > best.found.at)) best = { key, found };
  }
  return best;
}

export function lastSpeaker(says, keys) {
  let first = null;
  let best = null;
  let at = 0;
  for (const key of keys) {
    if (first === null) first = key;
    const said = says.get(key);
    if (said && said.at > at) {
      best = key;
      at = said.at;
    }
  }
  return best ?? first;
}
