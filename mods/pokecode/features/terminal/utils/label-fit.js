const strip = (text) => String(text ?? "").replace(/\s+/g, "");

export function labelFits(option, asked) {
  const shown = strip(option?.label);
  const wanted = strip(asked);
  if (shown === "" || !wanted.startsWith(shown)) return false;
  return strip(option.description).startsWith(wanted.slice(shown.length));
}
