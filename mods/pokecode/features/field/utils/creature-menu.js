export const CREATURE_LABELS = Object.freeze({
  open: "Open",
  follow: "Follow",
  unfollow: "Unfollow",
  peek: "Peek",
});

function openItem(creature, { actions }) {
  if (creature.helperKey === null) return [];
  return [
    {
      id: "open",
      label: CREATURE_LABELS.open,
      run: (cx) => actions.open(creature.helperKey, cx),
    },
  ];
}

function followItem(creature, { following, actions }) {
  if (creature.info === null) return [];
  if (following)
    return [{ id: "unfollow", label: CREATURE_LABELS.unfollow, run: (cx) => actions.unfollow(cx) }];
  return [
    {
      id: "follow",
      label: CREATURE_LABELS.follow,
      run: (cx) => actions.follow(creature.id, cx),
    },
  ];
}

function peekItem(creature, { actions }) {
  const terminal = creature.info?.terminal ?? null;
  if (terminal === null) return [];
  return [{ id: "peek", label: CREATURE_LABELS.peek, run: () => actions.peek(terminal) }];
}

/**
 * @param {{ id: string, helperKey: string | null, info: { terminal?: string } | null }} creature
 * @param {{
 *   following: boolean,
 *   actions: {
 *     open: (key: string, cx: any) => void,
 *     follow: (id: string, cx: any) => void,
 *     unfollow: (cx: any) => void,
 *     peek: (terminal: string) => void,
 *   },
 * }} env
 */
export function helperMenu(creature, env) {
  return [...openItem(creature, env), ...followItem(creature, env), ...peekItem(creature, env)];
}
