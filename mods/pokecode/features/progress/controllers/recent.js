import { projectTopics } from "../utils/project.js";
import { parseRecord } from "../utils/record.js";

const RECENT_MAX = 5;
const RECORD_EXTENSION = ".json";

export function createRecent({ dir, readdir, readText }) {
  const records = new Map();
  let fresh = null;
  let topics = [];

  async function recordAt(name) {
    if (!records.has(name)) records.set(name, readText(`${dir}/${name}`).then(parseRecord));
    const record = await records.get(name);
    if (record === null) records.delete(name);
    return record;
  }

  async function others(skip) {
    let names = [];
    try {
      names = await readdir(dir);
    } catch {
      return [];
    }
    const found = [];
    for (const name of names) {
      if (!name.endsWith(RECORD_EXTENSION) || name === `${skip}${RECORD_EXTENSION}`) continue;
      const record = await recordAt(name);
      if (record !== null) found.push(record);
    }
    return found;
  }

  async function scan(session, cwd) {
    if (cwd === null) return [];
    const offered = [];
    for (const entry of projectTopics(await others(session), cwd)) {
      if ((await readText(entry.checklist ?? entry.plan)) === null) continue;
      offered.push(entry);
      if (offered.length === RECENT_MAX) break;
    }
    return offered;
  }

  const reset = () => {
    fresh = null;
  };

  return {
    reset,
    async offered({ session, cwd }) {
      const key = `${session}\n${cwd}`;
      if (fresh !== key) {
        fresh = key;
        topics = await scan(session, cwd);
      }
      return topics;
    },
    find: (topic) => topics.find((entry) => entry.topic === topic) ?? null,
    changed(paths) {
      reset();
      if (paths.includes(dir)) return records.clear();
      for (const path of paths) records.delete(path.slice(path.lastIndexOf("/") + 1));
    },
    forget() {
      reset();
      records.clear();
      topics = [];
    },
  };
}
