/**
 * @param {{ tabs?: { id: string }[], folder?: string } | null | undefined} space
 * @param {{ tab: string, cwd?: string | null }[]} [panes]
 * @returns {string}
 */
export function spaceFolder(space, panes = []) {
  if (!space) return "";
  const tabs = new Set((space.tabs ?? []).map((tab) => tab.id));
  return panes.find((pane) => tabs.has(pane.tab) && pane.cwd)?.cwd || space.folder || "";
}
