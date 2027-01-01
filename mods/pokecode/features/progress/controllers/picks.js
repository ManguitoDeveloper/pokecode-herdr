import { isSessionId, topicOf } from "../utils/record.js";

const PICKS_MAX = 50;
const PICKS_VERSION = 1;

const pickOf = (entry) => {
  const topic = isSessionId(entry?.session) ? topicOf(entry) : null;
  return topic === null ? null : { session: entry.session, ...topic };
};

function parsePicks(text) {
  try {
    const stored = JSON.parse(text);
    if (stored?.v !== PICKS_VERSION || !Array.isArray(stored.picks)) return [];
    return stored.picks
      .map(pickOf)
      .filter((pick) => pick !== null)
      .slice(0, PICKS_MAX);
  } catch {
    return [];
  }
}

export function createPicks({ path, readTextFile, writeTextFile }) {
  let known = null;

  async function read() {
    known = await readTextFile(path);
    return parsePicks(known);
  }

  const latest = () => read().catch(() => parsePicks(known));

  async function write(change) {
    const picks = change(await read());
    if (picks === null) return;
    const text = JSON.stringify({ v: PICKS_VERSION, picks });
    await writeTextFile(path, text, known);
    known = text;
  }

  const save = (change) =>
    write(change)
      .catch(() => write(change))
      .then(
        () => true,
        () => false
      );

  const without = (picks, session) => picks.filter((pick) => pick.session !== session);

  return {
    async get(session) {
      return (await latest()).find((pick) => pick.session === session) ?? null;
    },
    set(session, { topic, checklist, plan, at }) {
      const entry = { session, topic, checklist, plan, at };
      return save((picks) => [entry, ...without(picks, session)].slice(0, PICKS_MAX));
    },
    drop(session) {
      return save((picks) =>
        picks.some((pick) => pick.session === session) ? without(picks, session) : null
      );
    },
  };
}
