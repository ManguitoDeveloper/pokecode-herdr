const UNTITLED = "Chat";

const KINDS = {
  blocked: {
    level: "warning",
    body: (after) => {
      const tool = after.working?.tool;
      if (typeof tool === "string" && tool !== "") return `${tool} needs your answer`;
      return "Needs your answer";
    },
    arrived: (before, after) => before.state !== "blocked" && after.state === "blocked",
    unseen: (_after, view) => view.shown !== true,
  },
  done: {
    level: "success",
    body: () => "Finished",
    arrived: (before, after) => before.state !== "done" && after.state === "done",
    unseen: (after, view) => after.unread === true && view.shown !== true,
  },
};

function kindOf(before, after, view) {
  return Object.keys(KINDS).find(
    (name) => KINDS[name].arrived(before, after) && KINDS[name].unseen(after, view)
  );
}

export function attentionFor(before, after, view = {}) {
  if (!before || !after) return null;
  const kind = kindOf(before, after, view);
  if (kind === undefined) return null;
  let action = null;
  if (after.tab) action = { name: "tab.select", args: { id: after.tab } };
  return {
    kind,
    chat: after.chat,
    title: after.title || UNTITLED,
    body: KINDS[kind].body(after),
    level: KINDS[kind].level,
    action,
  };
}
