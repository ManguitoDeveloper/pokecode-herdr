export const TOP_SCREENS = 1;
export const COOLDOWN_MS = 250;

export function scrollTopOf(viewport, content) {
  return Math.max(0, viewport.y - content.y);
}

export function reachesTop({ scrollTop, delta, view }) {
  return delta > 0 && scrollTop - delta <= view * TOP_SCREENS;
}

export function rearmed({
  scrollTop,
  view,
  height,
  loadedHeight,
  loadedAt,
  now,
  cooldown = COOLDOWN_MS,
}) {
  if (scrollTop > view * TOP_SCREENS) return true;
  return height !== loadedHeight && now - loadedAt >= cooldown;
}

export function rowTops(ids, heights, { pad, head, gap }) {
  const rows = [];
  let top = pad + head;
  for (const id of ids) {
    const height = heights.get(id);
    if (height === undefined) return null;
    rows.push({ id, top, bottom: top + height });
    top += height + gap;
  }
  return rows;
}

export function anchorAt(rows, scrollTop, view) {
  if (rows === null || rows.length === 0) return null;
  const first = rows.find((row) => row.bottom > scrollTop) ?? rows[rows.length - 1];
  const edge = scrollTop + view;
  const last = rows.findLast((row) => row.top < edge) ?? first;
  const hiddenAbove = Math.max(0, scrollTop - first.top);
  const hiddenBelow = Math.max(0, last.bottom - edge);
  const edgeName = hiddenBelow < hiddenAbove ? "bottom" : "top";
  return { first: first.id, last: last.id, edge: edgeName };
}
