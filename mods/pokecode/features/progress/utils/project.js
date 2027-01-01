const PROJECT_ROOT = /^(.*?)\/(?:\.claude|\.agents\/state)\//;

const comparable = (folder) =>
  folder
    .replace(/\/{2,}/g, "/")
    .replace(/(?<=.)\/$/, "")
    .replace(/^\/private(?=\/(?:tmp|var)(?:\/|$))/, "")
    .toLowerCase();

const within = (inner, outer) => inner === outer || inner.startsWith(`${outer}/`);

function belongs(entry, recordCwd, mine) {
  if (recordCwd !== null && comparable(recordCwd) === mine) return true;
  const root = comparable(PROJECT_ROOT.exec(entry.checklist ?? entry.plan)?.[1] ?? "");
  if (root === "") return false;
  return within(root, mine) || (entry.checklist !== null && within(mine, root));
}

export function projectTopics(records, cwd) {
  if (cwd === null) return [];
  const mine = comparable(cwd);
  const newest = records
    .flatMap((record) => record.topics.filter((entry) => belongs(entry, record.cwd, mine)))
    .sort((left, right) => right.at - left.at);
  const found = new Map();
  for (const entry of newest) if (!found.has(entry.topic)) found.set(entry.topic, entry);
  return [...found.values()];
}
