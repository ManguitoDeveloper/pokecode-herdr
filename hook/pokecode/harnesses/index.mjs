const HARNESSES = Object.freeze({
  claude: () => import("./claude.mjs"),
  antigravity: () => import("./antigravity.mjs"),
});

export const harnessIds = Object.freeze(Object.keys(HARNESSES));

export const loadHarness = async (id) => {
  if (!Object.hasOwn(HARNESSES, id)) return null;
  return HARNESSES[id]();
};
