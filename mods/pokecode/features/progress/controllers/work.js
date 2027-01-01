import {
  checklistInFolder,
  checklistSection,
  humanPlanFolder,
  isAllowedPath,
  pairedChecklistPath,
  pairedPlanPath,
  usesStatusWords,
} from "../progress.model.js";

const NO_TEXT = Object.freeze({ text: null, missing: false });

const allowed = (path) => (isAllowedPath(path) ? path : null);
const folderOf = (path) => path.slice(0, path.lastIndexOf("/"));

function sectionOf({ checklist, checklistPath, planPath }, located) {
  if (!located) return checklist;
  const slice =
    checklist.text === null ? null : checklistSection(checklistPath, checklist.text, planPath);
  return { text: slice?.text ?? null, missing: checklist.missing };
}

export function createWorkReader({ readText, readdir }) {
  const texts = new Map();

  async function readKept(path) {
    const text = await readText(path);
    if (text !== null) {
      texts.set(path, text);
      return { text, missing: false };
    }
    if (texts.has(path)) return { text: texts.get(path), missing: true };
    return NO_TEXT;
  }

  async function candidateChecklists(entry, topics, sameName) {
    const bound = topics.map((item) => item.checklist).filter((path) => path !== null);
    const folder = humanPlanFolder(entry.plan);
    let names = [];
    try {
      names = folder === null ? [] : await readdir(folder);
    } catch {
      names = [];
    }
    const beside = names
      .map((name) => checklistInFolder(folder, name))
      .filter((path) => path !== null);
    return [...new Set([...bound, ...beside])].filter((path) => path !== sameName);
  }

  async function locateSection(entry, topics) {
    if (entry.checklist !== null || entry.plan === null) return null;
    const sameName = allowed(pairedChecklistPath(entry.plan));
    if (sameName !== null && (await readText(sameName)) !== null) return null;
    for (const path of await candidateChecklists(entry, topics, sameName)) {
      const text = await readText(path);
      const section = text === null ? null : checklistSection(path, text, entry.plan);
      if (section !== null) return { path, section };
    }
    return null;
  }

  async function readPair(entry, located) {
    const named = entry?.checklist ?? null;
    const planned = entry?.plan ?? null;
    const sought =
      named === null && planned !== null
        ? (located?.path ?? allowed(pairedChecklistPath(planned)))
        : named;
    const checklist = sought === null ? NO_TEXT : await readKept(sought);
    const checklistPath = checklist.text === null ? null : sought;
    const linked = checklistPath === null ? null : pairedPlanPath(checklistPath, checklist.text);
    const planPath = planned ?? linked;
    const plan = checklistPath === null && planPath !== null ? await readKept(planPath) : NO_TEXT;
    return { checklist, checklistPath, plan, planPath };
  }

  async function readWork(entry, located) {
    const { checklist, checklistPath, plan, planPath } = await readPair(entry, located);
    const folders = [checklistPath, plan.text === null ? null : planPath]
      .filter((path) => path !== null)
      .map(folderOf);
    const unread = entry !== null && checklist.text === null && plan.text === null;
    return {
      checklist: sectionOf({ checklist, checklistPath, planPath }, located),
      words: usesStatusWords(checklistPath),
      plan,
      planPath,
      folders,
      missing: checklist.missing || plan.missing || unread,
    };
  }

  return {
    forget: () => texts.clear(),
    async readable(entry) {
      return (await readKept(entry.checklist ?? entry.plan)).text !== null;
    },
    async show(topics, chosen) {
      const entry = topics.find((item) => item.topic === chosen) ?? topics[0] ?? null;
      const located = new Map();
      for (const item of topics) located.set(item.topic, await locateSection(item, topics));
      const labels = Object.fromEntries(
        [...located]
          .filter(([, found]) => found !== null)
          .map(([name, found]) => [name, found.section.title])
      );
      const work = await readWork(entry, located.get(entry?.topic) ?? null);
      return { entry, labels, work };
    },
  };
}
