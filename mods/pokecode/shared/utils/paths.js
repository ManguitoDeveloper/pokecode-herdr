const CWD_MAX = 22;

export function shortCwd(cwd, home, max = CWD_MAX) {
  if (!cwd) return "";
  let shown = cwd;
  if (home && (cwd === home || cwd.startsWith(`${home}/`))) shown = `~${cwd.slice(home.length)}`;
  if (shown.length <= max) return shown;
  return `…${shown.slice(shown.length - (max - 1))}`;
}
