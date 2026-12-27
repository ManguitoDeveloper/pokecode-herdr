export function spaceRootOf(root) {
  if (typeof root !== "string" || !root.startsWith("/")) return "";
  if (root.length === 1) return root;
  return root.replace(/\/+$/, "");
}

export function workRoot(config, root) {
  const space = spaceRootOf(root);
  if (space !== "") return space;
  return config?.workspaceRoot ?? "";
}

export function rootedConfig(config, root) {
  const space = spaceRootOf(root);
  if (space === "") return config;
  return { ...config, workspaceRoot: space };
}
