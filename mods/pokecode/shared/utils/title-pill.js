/**
 * @typedef {{ left: number, top: number, width: number, height: number }} Box
 * @typedef {{ rect: Box, logo: Box, lightsSpot: [number, number], row2: Box }} TitlePill
 * @typedef {{ height: number, lights: number, lightsHeight: number, logo: number, gap: number }} TopRowSizes
 * @typedef {{ pad: number, logoInset: number, rowHeight: number, rowGap: number }} TitlePillSizes
 */

/**
 * @param {{ topRow: TopRowSizes, titlePill: TitlePillSizes, margin: number, hud: { top: number } }} tokens
 * @param {number} [row2Width]
 * @returns {TitlePill}
 */
export function titlePillLayout(tokens, row2Width = 0) {
  const { topRow, titlePill, margin, hud } = tokens;
  const { pad, logoInset, rowHeight, rowGap } = titlePill;
  const columnLeft = margin + pad + logoInset + topRow.logo + topRow.gap;
  const columnWidth = Math.max(topRow.lights, row2Width);
  return {
    rect: {
      left: margin,
      top: hud.top,
      width: columnLeft + columnWidth + pad - margin,
      height: topRow.height,
    },
    logo: {
      left: margin + pad + logoInset,
      top: hud.top + (topRow.height - topRow.logo) / 2,
      width: topRow.logo,
      height: topRow.logo,
    },
    lightsSpot: [columnLeft, hud.top + pad],
    row2: {
      left: columnLeft,
      top: hud.top + pad + topRow.lightsHeight + rowGap,
      width: columnWidth,
      height: rowHeight,
    },
  };
}
