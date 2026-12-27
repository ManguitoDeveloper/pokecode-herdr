const TOKEN_UNITS = ["k", "M", "B"];

export const finite = (value) => typeof value === "number" && Number.isFinite(value);

function scaled(value) {
  if (value < 10) return Math.round(value * 10) / 10;
  return Math.round(value);
}

export function formatTokens(count, unitGap = "") {
  if (!finite(count) || count < 0) return "";
  if (count < 1000) return String(Math.round(count));
  let unit = 0;
  let value = count / 1000;
  while (scaled(value) >= 1000 && unit < TOKEN_UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${scaled(value)}${unitGap}${TOKEN_UNITS[unit]}`;
}
